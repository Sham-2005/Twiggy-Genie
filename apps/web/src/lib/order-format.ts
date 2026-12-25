import type { BadgeVariant } from '../components/ui/primitives';

export const TERMINAL_ORDER_STATUSES = new Set<string>(['DELIVERED', 'CANCELLED']);

export function formatOrderStatusLabel(status: string): string {
  return status
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());
}

export function getOrderStatusBadgeVariant(status: string): BadgeVariant {
  switch (status) {
    case 'DELIVERED':
      return 'success';
    case 'CANCELLED':
      return 'danger';
    case 'OUT_FOR_DELIVERY':
      return 'accent';
    case 'PREPARING':
    case 'ACCEPTED':
      return 'lime';
    case 'PLACED':
      return 'primary';
    default:
      return 'neutral';
  }
}

export function formatOrderDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function formatPaymentMethodLabel(method: string): string {
  if (method === 'ONLINE_PLACEHOLDER') return 'Online (placeholder)';
  if (method === 'COD') return 'Cash on delivery';
  return formatOrderStatusLabel(method);
}
