import crypto from 'node:crypto';
import type { PaymentMethodDto } from '@twiggy/shared';

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generateConfirmationId(): string {
  return `cfm_${crypto.randomBytes(18).toString('base64url')}`;
}

export function computeCartFingerprint(input: {
  cartId: string;
  restaurantId: string;
  items: { dishId: string; quantity: number; unitPricePaise: number; notes: string | null }[];
}): string {
  const normalized = [...input.items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((item) => ({
      dishId: item.dishId,
      quantity: item.quantity,
      unitPricePaise: item.unitPricePaise,
      notes: item.notes ?? null,
    }));
  return sha256(
    JSON.stringify({
      cartId: input.cartId,
      restaurantId: input.restaurantId,
      items: normalized,
    }),
  );
}

export function computeAddressFingerprint(address: {
  id: string;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  state: string | null;
  postalCode: string | null;
  lat: number | null;
  lng: number | null;
}): string {
  return sha256(
    JSON.stringify({
      id: address.id,
      line1: address.line1,
      line2: address.line2,
      landmark: address.landmark,
      city: address.city,
      state: address.state,
      postalCode: address.postalCode,
      lat: address.lat,
      lng: address.lng,
    }),
  );
}

export function computeSafetyFingerprint(profile: {
  dietaryCodes: string[];
  allergies: { code: string; severity: string }[];
}): string {
  const dietaryCodes = [...profile.dietaryCodes].sort();
  const allergies = [...profile.allergies].sort((a, b) => a.code.localeCompare(b.code));
  return sha256(JSON.stringify({ dietaryCodes, allergies }));
}

export function computeSnapshotHash(input: {
  userId: string;
  cartFingerprint: string;
  addressFingerprint: string;
  safetyFingerprint: string;
  couponCode: string | null;
  paymentMethod: PaymentMethodDto;
  totalPaise: number;
}): string {
  return sha256(
    JSON.stringify({
      userId: input.userId,
      cartFingerprint: input.cartFingerprint,
      addressFingerprint: input.addressFingerprint,
      safetyFingerprint: input.safetyFingerprint,
      couponCode: input.couponCode,
      paymentMethod: input.paymentMethod,
      totalPaise: input.totalPaise,
    }),
  );
}
