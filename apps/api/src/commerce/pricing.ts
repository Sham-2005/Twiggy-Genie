import type { PricingBreakdownDto, PricingDisclosure } from '@twiggy/shared';

export const HIGH_VALUE_ORDER_THRESHOLD_PAISE = 200_000; // ₹2,000.00
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes

export interface PricingConfig {
  taxRateBps: number; // e.g. 500 = 5.00%
  deliveryFeeBasePaise: number;
  deliveryFeePerKmPaise: number;
  freeDeliveryThresholdPaise: number;
  platformFeePaise: number;
}

export interface PricedLineInput {
  unitPriceRupees: number;
  quantity: number;
}

export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

export function paiseToRupeesInteger(paise: number): number {
  return Math.round(paise / 100);
}

export function formatPaiseAsRupees(paise: number): string {
  const whole = Math.floor(paise / 100);
  const frac = Math.abs(paise % 100)
    .toString()
    .padStart(2, '0');
  return `${whole}.${frac}`;
}

export function calculateDeliveryFeePaise(
  subtotalPaise: number,
  distanceKm: number | null,
  config: PricingConfig,
): number {
  if (subtotalPaise === 0) return 0;
  if (config.freeDeliveryThresholdPaise > 0 && subtotalPaise >= config.freeDeliveryThresholdPaise) {
    return 0;
  }
  const distanceCharge =
    distanceKm !== null && distanceKm > 0
      ? Math.round(Math.ceil(distanceKm) * config.deliveryFeePerKmPaise)
      : 0;
  return config.deliveryFeeBasePaise + distanceCharge;
}

/**
 * Centralized exact integer-paise pricing engine.
 * Eliminates floating-point drift; all rates are explicitly configured and disclosed.
 */
export function calculatePricingBreakdown(input: {
  items: PricedLineInput[];
  discountPaise: number;
  couponCode: string | null;
  distanceKm: number | null;
  config: PricingConfig;
}): PricingBreakdownDto {
  const subtotalPaise = input.items.reduce((sum, item) => {
    const unitPaise = rupeesToPaise(item.unitPriceRupees);
    return sum + unitPaise * item.quantity;
  }, 0);

  const discountPaise = Math.max(0, Math.min(subtotalPaise, Math.round(input.discountPaise)));
  const taxableAmountPaise = Math.max(0, subtotalPaise - discountPaise);

  // Integer basis-point multiplication with half-up rounding
  const taxPaise = Math.round((taxableAmountPaise * input.config.taxRateBps) / 10_000);
  const deliveryFeePaise = calculateDeliveryFeePaise(subtotalPaise, input.distanceKm, input.config);
  const platformFeePaise = subtotalPaise > 0 ? Math.max(0, input.config.platformFeePaise) : 0;
  const totalPaise = taxableAmountPaise + taxPaise + deliveryFeePaise + platformFeePaise;

  const taxPct = (input.config.taxRateBps / 100).toFixed(2).replace(/\.00$/, '');
  const disclosure: PricingDisclosure = {
    taxRateBps: input.config.taxRateBps,
    taxLabel: `Configured tax (${taxPct}%) applied after discounts`,
    deliveryBasePaise: input.config.deliveryFeeBasePaise,
    deliveryPerKmPaise: input.config.deliveryFeePerKmPaise,
    freeDeliveryThresholdPaise: input.config.freeDeliveryThresholdPaise,
    platformFeePaise: input.config.platformFeePaise,
  };

  return {
    currency: 'INR',
    subtotalPaise,
    discountPaise,
    couponCode: discountPaise > 0 ? input.couponCode : null,
    taxableAmountPaise,
    taxPaise,
    deliveryFeePaise,
    platformFeePaise,
    totalPaise,
    totalRupees: formatPaiseAsRupees(totalPaise),
    disclosure,
  };
}
