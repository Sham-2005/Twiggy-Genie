export type DiscountTypeDto = 'PERCENTAGE' | 'FIXED';

export type PaymentMethodDto = 'COD' | 'ONLINE_PLACEHOLDER';

export type PaymentStatusDto = 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'REFUNDED';

export type OrderLifecycleStatus =
  | 'PENDING'
  | 'AWAITING_CONFIRMATION'
  | 'CONFIRMED'
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface PricingDisclosure {
  taxRateBps: number;
  taxLabel: string;
  deliveryBasePaise: number;
  deliveryPerKmPaise: number;
  freeDeliveryThresholdPaise: number;
  platformFeePaise: number;
}

export interface PricingBreakdownDto {
  currency: 'INR';
  subtotalPaise: number;
  discountPaise: number;
  couponCode: string | null;
  taxableAmountPaise: number;
  taxPaise: number;
  deliveryFeePaise: number;
  platformFeePaise: number;
  totalPaise: number;
  totalRupees: string;
  disclosure: PricingDisclosure;
}

export interface CartItemDto {
  id: string;
  dishId: string;
  dishName: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  isAvailable: boolean;
  isOrderable: boolean;
  vegType: 'VEG' | 'EGG' | 'NONVEG';
  jainFriendly: boolean;
  allergens: { code: string; label: string }[];
  notes: string | null;
}

export interface CartDto {
  id: string;
  restaurantId: string | null;
  restaurantName: string | null;
  restaurantCity: string | null;
  restaurantIsOpen: boolean | null;
  items: CartItemDto[];
  itemCount: number;
  subtotalPaise: number;
  currency: 'INR';
  updatedAt: string;
}

export interface DietarySafetyWarning {
  dishId: string;
  dishName: string;
  severity: 'WARNING' | 'ALLERGEN_CONFLICT';
  reason: string;
  code: string;
}

export interface CouponDto {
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
  expiresAt: string | null;
  isActive: boolean;
}

export interface CheckoutPreviewDto {
  confirmationId: string;
  expiresAt: string;
  requiresHighValueConfirmation: boolean;
  highValueConfirmed: boolean;
  highValueThresholdPaise: number;
  paymentMethod: PaymentMethodDto;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isCurrentlyOpen: boolean;
  };
  deliveryAddress: {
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
  };
  items: {
    dishId: string;
    dishName: string;
    quantity: number;
    unitPricePaise: number;
    lineTotalPaise: number;
    notes: string | null;
  }[];
  pricing: PricingBreakdownDto;
  estimatedDeliveryMinutes: number | null;
  estimatedDistanceKm: number | null;
  safetyWarnings: DietarySafetyWarning[];
}

export interface OrderItemDto {
  id: string;
  dishId: string;
  dishName: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  notes: string | null;
}

export interface OrderStatusHistoryDto {
  fromStatus: OrderLifecycleStatus | null;
  toStatus: OrderLifecycleStatus;
  reason: string | null;
  createdAt: string;
}

export interface PaymentDto {
  id: string;
  method: PaymentMethodDto;
  status: PaymentStatusDto;
  amountPaise: number;
  currency: 'INR';
  provider: string;
  externalReference: string | null;
  failureReason: string | null;
  updatedAt: string;
}

export interface OrderDto {
  id: string;
  orderNumber: string;
  status: OrderLifecycleStatus;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  };
  deliveryAddress: Record<string, unknown> | null;
  items: OrderItemDto[];
  pricing: {
    currency: 'INR';
    subtotalPaise: number;
    discountPaise: number;
    deliveryFeePaise: number;
    platformFeePaise: number;
    taxPaise: number;
    totalPaise: number;
    couponCode: string | null;
  };
  paymentMethod: PaymentMethodDto;
  paymentStatus: PaymentStatusDto;
  payment: PaymentDto | null;
  estimatedPrepMinutes: number | null;
  estimatedDeliveryMinutes: number | null;
  cancellationReason: string | null;
  cancelledAt: string | null;
  notes: string | null;
  idempotencyKey?: string | null;
  statusHistory: OrderStatusHistoryDto[];
  placedAt: string;
  updatedAt: string;
}

export type SimulatedMovementState = 'AT_RESTAURANT' | 'IN_TRANSIT' | 'DELIVERED' | 'CANCELLED';

export interface GeoPointDto {
  lat: number;
  lng: number;
}

export interface SimulatedDeliveryDto {
  isSimulated: true;
  movementState: SimulatedMovementState;
  progressPercent: number; // 0..100, deterministic from server OUT_FOR_DELIVERY timestamp
  remainingMinutes: number | null;
  hasCoordinates: boolean;
  destinationApproximated: boolean;
  restaurantLocation: GeoPointDto | null;
  destinationLocation: GeoPointDto | null;
  riderLocation: GeoPointDto | null;
  routeWaypoints: GeoPointDto[];
  startedAt: string | null;
  checkedAt: string;
  disclaimer: string;
}

export interface OrderTrackingDto {
  orderId: string;
  orderNumber: string;
  status: OrderLifecycleStatus;
  isSimulatedProgress: true;
  trackingDisclaimer: string;
  estimatedDeliveryMinutes: number | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  };
  items: { dishId: string; dishName: string; quantity: number }[];
  timeline: OrderStatusHistoryDto[];
  paymentStatus: PaymentStatusDto;
  canCancel: boolean;
  deliverySimulation?: SimulatedDeliveryDto;
}
