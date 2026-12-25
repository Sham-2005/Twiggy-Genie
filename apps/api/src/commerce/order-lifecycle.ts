import type { OrderLifecycleStatus } from '@twiggy/shared';

const ALLOWED_TRANSITIONS = new Map<OrderLifecycleStatus, readonly OrderLifecycleStatus[]>([
  ['PLACED', ['ACCEPTED', 'CANCELLED']],
  ['ACCEPTED', ['PREPARING', 'CANCELLED']],
  ['PREPARING', ['OUT_FOR_DELIVERY']],
  ['OUT_FOR_DELIVERY', ['DELIVERED']],
  ['DELIVERED', []],
  ['CANCELLED', []],
  ['PENDING', ['PLACED', 'CANCELLED']],
  ['AWAITING_CONFIRMATION', ['PLACED', 'CANCELLED']],
  ['CONFIRMED', ['PREPARING', 'CANCELLED']],
]);

const CUSTOMER_CANCELLABLE_STATUSES = new Set<OrderLifecycleStatus>(['PLACED', 'ACCEPTED']);

export function canTransitionOrderStatus(
  fromStatus: OrderLifecycleStatus,
  toStatus: OrderLifecycleStatus,
): boolean {
  const allowed = ALLOWED_TRANSITIONS.get(fromStatus);
  return allowed ? allowed.includes(toStatus) : false;
}

export function canCustomerCancelOrder(status: OrderLifecycleStatus): boolean {
  return CUSTOMER_CANCELLABLE_STATUSES.has(status);
}

export function getAllowedNextStatuses(
  status: OrderLifecycleStatus,
): readonly OrderLifecycleStatus[] {
  return ALLOWED_TRANSITIONS.get(status) ?? [];
}
