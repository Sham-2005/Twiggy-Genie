import { describe, expect, it } from 'vitest';
import { evaluateCoupon, type CouponRecord } from '../../apps/api/src/commerce/coupons.js';
import {
  canCustomerCancelOrder,
  canTransitionOrderStatus,
} from '../../apps/api/src/commerce/order-lifecycle.js';
import {
  calculatePricingBreakdown,
  formatPaiseAsRupees,
  rupeesToPaise,
  type PricingConfig,
} from '../../apps/api/src/commerce/pricing.js';

const testConfig: PricingConfig = {
  taxRateBps: 500, // 5%
  deliveryFeeBasePaise: 3000, // ₹30
  deliveryFeePerKmPaise: 500, // ₹5/km
  freeDeliveryThresholdPaise: 49_900, // ₹499
  platformFeePaise: 500, // ₹5
};

describe('Pricing engine (exact integer paise)', () => {
  it('calculates subtotal, discount, tax, delivery, platform fee, and total with zero float drift', () => {
    const breakdown = calculatePricingBreakdown({
      items: [
        { unitPriceRupees: 199, quantity: 2 },
        { unitPriceRupees: 99, quantity: 1 },
      ],
      discountPaise: 5000, // ₹50
      couponCode: 'SAVE50',
      distanceKm: 2.3, // ceil = 3 km -> 3000 + 1500 = 4500 paise
      config: testConfig,
    });

    expect(breakdown.subtotalPaise).toBe(49_700);
    expect(breakdown.discountPaise).toBe(5000);
    expect(breakdown.taxableAmountPaise).toBe(44_700);
    expect(breakdown.taxPaise).toBe(2235); // 5% of 44700
    expect(breakdown.deliveryFeePaise).toBe(4500);
    expect(breakdown.platformFeePaise).toBe(500);
    expect(breakdown.totalPaise).toBe(44_700 + 2235 + 4500 + 500);
    expect(breakdown.totalRupees).toBe(formatPaiseAsRupees(breakdown.totalPaise));
    expect(breakdown.disclosure.taxRateBps).toBe(500);
  });

  it('waives delivery fee at or above the free delivery threshold', () => {
    const breakdown = calculatePricingBreakdown({
      items: [{ unitPriceRupees: 500, quantity: 1 }],
      discountPaise: 0,
      couponCode: null,
      distanceKm: 8,
      config: testConfig,
    });
    expect(breakdown.deliveryFeePaise).toBe(0);
    expect(rupeesToPaise(500)).toBe(50_000);
  });
});

describe('Coupon evaluation engine', () => {
  const baseCoupon: CouponRecord = {
    id: 'c-1',
    code: 'WELCOME20',
    description: '20% off up to ₹100',
    discountType: 'PERCENTAGE',
    discountValue: 20,
    minOrderPaise: 20_000,
    maxDiscountPaise: 10_000,
    maxTotalUses: 100,
    maxUsesPerUser: 1,
    totalUses: 10,
    expiresAt: new Date(Date.now() + 86_400_000),
    isActive: true,
  };

  it('applies percentage discount capped at maxDiscountPaise', () => {
    const res = evaluateCoupon(baseCoupon, 80_000, 0);
    expect(res).toEqual({ valid: true, discountPaise: 10_000, code: 'WELCOME20' });
  });

  it('enforces minimum order, expiry, global limit, and per-user limit', () => {
    expect(evaluateCoupon(baseCoupon, 10_000, 0).valid).toBe(false);
    expect(
      evaluateCoupon({ ...baseCoupon, expiresAt: new Date(Date.now() - 1000) }, 50_000, 0).valid,
    ).toBe(false);
    expect(evaluateCoupon({ ...baseCoupon, totalUses: 100 }, 50_000, 0).valid).toBe(false);
    expect(evaluateCoupon(baseCoupon, 50_000, 1).valid).toBe(false);
    expect(evaluateCoupon({ ...baseCoupon, isActive: false }, 50_000, 0).valid).toBe(false);
  });
});

describe('Order lifecycle state machine', () => {
  it('enforces strict lifecycle transitions and cancellation rules', () => {
    expect(canTransitionOrderStatus('PLACED', 'ACCEPTED')).toBe(true);
    expect(canTransitionOrderStatus('ACCEPTED', 'PREPARING')).toBe(true);
    expect(canTransitionOrderStatus('PREPARING', 'OUT_FOR_DELIVERY')).toBe(true);
    expect(canTransitionOrderStatus('OUT_FOR_DELIVERY', 'DELIVERED')).toBe(true);

    // Invalid skips / regressions
    expect(canTransitionOrderStatus('PLACED', 'DELIVERED')).toBe(false);
    expect(canTransitionOrderStatus('PREPARING', 'CANCELLED')).toBe(false);
    expect(canTransitionOrderStatus('DELIVERED', 'CANCELLED')).toBe(false);

    expect(canCustomerCancelOrder('PLACED')).toBe(true);
    expect(canCustomerCancelOrder('ACCEPTED')).toBe(true);
    expect(canCustomerCancelOrder('PREPARING')).toBe(false);
    expect(canCustomerCancelOrder('OUT_FOR_DELIVERY')).toBe(false);
  });
});
