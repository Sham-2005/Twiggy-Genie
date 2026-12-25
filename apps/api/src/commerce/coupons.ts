import type { DiscountTypeDto } from '@twiggy/shared';

export interface CouponRecord {
  id: string;
  code: string;
  description: string;
  discountType: DiscountTypeDto;
  discountValue: number;
  minOrderPaise: number;
  maxDiscountPaise: number | null;
  maxTotalUses: number | null;
  maxUsesPerUser: number;
  totalUses: number;
  expiresAt: Date | null;
  isActive: boolean;
}

export type CouponEvaluationResult =
  | { valid: true; discountPaise: number; code: string }
  | { valid: false; code: string; reason: string };

/**
 * Pure coupon validation and integer-paise discount computation.
 */
export function evaluateCoupon(
  coupon: CouponRecord,
  subtotalPaise: number,
  userUsageCount: number,
  now: Date = new Date(),
): CouponEvaluationResult {
  if (!coupon.isActive) {
    return { valid: false, code: 'COUPON_INACTIVE', reason: 'This coupon is no longer active.' };
  }
  if (coupon.expiresAt && coupon.expiresAt <= now) {
    return { valid: false, code: 'COUPON_EXPIRED', reason: 'This coupon has expired.' };
  }
  if (coupon.maxTotalUses !== null && coupon.totalUses >= coupon.maxTotalUses) {
    return {
      valid: false,
      code: 'COUPON_EXHAUSTED',
      reason: 'This coupon has reached its maximum global usage limit.',
    };
  }
  if (userUsageCount >= coupon.maxUsesPerUser) {
    return {
      valid: false,
      code: 'COUPON_USER_LIMIT_REACHED',
      reason: 'You have already used this coupon the maximum number of times.',
    };
  }
  if (subtotalPaise < coupon.minOrderPaise) {
    return {
      valid: false,
      code: 'COUPON_MIN_ORDER_NOT_MET',
      reason: `Minimum order value of ₹${(coupon.minOrderPaise / 100).toFixed(2)} is required for this coupon.`,
    };
  }

  let discountPaise =
    coupon.discountType === 'PERCENTAGE'
      ? Math.round((subtotalPaise * coupon.discountValue) / 100)
      : coupon.discountValue;

  if (coupon.maxDiscountPaise !== null) {
    discountPaise = Math.min(discountPaise, coupon.maxDiscountPaise);
  }
  discountPaise = Math.max(0, Math.min(subtotalPaise, discountPaise));

  return { valid: true, discountPaise, code: coupon.code };
}
