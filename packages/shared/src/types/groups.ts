import type {
  DietarySafetyWarning,
  OrderDto,
  PaymentMethodDto,
  PricingBreakdownDto,
} from './orders.js';

export type GroupOrderStatusDto = 'OPEN' | 'LOCKED' | 'ORDERED' | 'CANCELLED';

export type GroupMemberRoleDto = 'HOST' | 'MEMBER';

export interface GroupOrderMemberDto {
  id: string;
  userId: string;
  role: GroupMemberRoleDto;
  displayName: string;
  joinedAt: string;
  itemCount: number;
  subtotalPaise: number;
  dietaryCodes: string[];
  allergyCodes: string[];
}

export interface GroupOrderItemDto {
  id: string;
  groupOrderId: string;
  userId: string;
  memberDisplayName: string;
  dishId: string;
  dishName: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  vegType: 'VEG' | 'EGG' | 'NONVEG';
  jainFriendly: boolean;
  allergens: { code: string; label: string }[];
  isAvailable: boolean;
  isOrderable: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GroupOrderParticipantWarningDto extends DietarySafetyWarning {
  affectedUserId: string;
  affectedUserName: string;
}

export interface GroupOrderSummaryDto {
  id: string;
  code: string;
  invitePath: string;
  title: string | null;
  status: GroupOrderStatusDto;
  hostUserId: string;
  isHost: boolean;
  maxParticipants: number;
  memberCount: number;
  itemCount: number;
  combinedSubtotalPaise: number;
  expiresAt: string | null;
  isExpired: boolean;
  orderId: string | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isCurrentlyOpen: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

export interface GroupOrderDetailDto extends GroupOrderSummaryDto {
  members: GroupOrderMemberDto[];
  items: GroupOrderItemDto[];
  safetyWarnings: GroupOrderParticipantWarningDto[];
  checkoutPreview: GroupCheckoutPreviewDto | null;
}

export interface GroupCheckoutPreviewDto {
  groupOrderId: string;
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
  participants: {
    userId: string;
    displayName: string;
    role: GroupMemberRoleDto;
    subtotalPaise: number;
    itemCount: number;
  }[];
  items: {
    dishId: string;
    dishName: string;
    quantity: number;
    unitPricePaise: number;
    lineTotalPaise: number;
    notes: string | null;
    contributors: string[];
  }[];
  pricing: PricingBreakdownDto;
  estimatedDeliveryMinutes: number | null;
  estimatedDistanceKm: number | null;
  safetyWarnings: GroupOrderParticipantWarningDto[];
}

export interface GroupPlaceOrderResultDto {
  groupOrder: GroupOrderDetailDto;
  order: OrderDto;
  idempotentReplay: boolean;
}
