import {
  Check,
  CheckCircle2,
  ChefHat,
  Circle,
  ClipboardCheck,
  PackageCheck,
  Truck,
  XCircle,
} from 'lucide-react';
import type { OrderLifecycleStatus, OrderStatusHistoryDto } from '@twiggy/shared';
import { cn } from '../../lib/cn';
import { formatOrderDateTime, formatOrderStatusLabel } from '../../lib/order-format';

const LIFECYCLE_STAGES: {
  status: OrderLifecycleStatus;
  label: string;
  icon: typeof ClipboardCheck;
}[] = [
  { status: 'PLACED', label: 'Placed', icon: ClipboardCheck },
  { status: 'ACCEPTED', label: 'Accepted', icon: CheckCircle2 },
  { status: 'PREPARING', label: 'Preparing', icon: ChefHat },
  { status: 'OUT_FOR_DELIVERY', label: 'Out for delivery', icon: Truck },
  { status: 'DELIVERED', label: 'Delivered', icon: PackageCheck },
];

export function OrderProgressTracker({
  status,
  history,
  cancellationReason,
  cancelledAt,
}: {
  status: string;
  history: OrderStatusHistoryDto[];
  cancellationReason?: string | null;
  cancelledAt?: string | null;
}) {
  const timestampByStatus = new Map<string, string>();
  for (const entry of history) {
    if (!timestampByStatus.has(entry.toStatus)) {
      timestampByStatus.set(entry.toStatus, entry.createdAt);
    }
  }

  if (status === 'CANCELLED') {
    const cancelTime = cancelledAt ?? timestampByStatus.get('CANCELLED');
    return (
      <div
        role="status"
        className="rounded-2xl border border-danger/30 bg-danger-soft p-4 text-sm text-danger"
      >
        <div className="flex items-start gap-3">
          <XCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">Order cancelled</p>
            {cancelTime ? (
              <p className="text-xs opacity-90">Cancelled on {formatOrderDateTime(cancelTime)}</p>
            ) : null}
            {cancellationReason ? (
              <p className="text-xs opacity-90">Reason: {cancellationReason}</p>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  const currentIdx = LIFECYCLE_STAGES.findIndex((stage) => stage.status === status);

  if (currentIdx === -1) {
    return (
      <div
        role="status"
        className="rounded-2xl border border-border bg-surface-muted p-4 text-sm text-ink-muted"
      >
        Current order status: <strong className="text-ink">{formatOrderStatusLabel(status)}</strong>
        . Lifecycle stages will appear once the order advances to PLACED.
      </div>
    );
  }

  return (
    <ol aria-label="Order progress" className="grid grid-cols-1 gap-3 sm:grid-cols-5 sm:gap-2">
      {LIFECYCLE_STAGES.map((stage, idx) => {
        const Icon = stage.icon;
        const isCompleted =
          idx < currentIdx || (stage.status === 'DELIVERED' && idx === currentIdx);
        const isCurrent = idx === currentIdx && stage.status !== 'DELIVERED';
        const actualTimestamp = timestampByStatus.get(stage.status);

        return (
          <li
            key={stage.status}
            aria-current={isCurrent ? 'step' : undefined}
            className={cn(
              'flex items-center gap-3 rounded-2xl border p-3 sm:flex-col sm:items-center sm:text-center',
              isCurrent
                ? 'border-primary bg-primary-light'
                : isCompleted
                  ? 'border-success/30 bg-success-soft'
                  : 'border-border bg-bg',
            )}
          >
            <div
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                isCurrent
                  ? 'bg-primary text-secondary'
                  : isCompleted
                    ? 'bg-success text-white'
                    : 'bg-surface-muted text-ink-subtle',
              )}
            >
              {isCompleted ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : isCurrent ? (
                <Icon className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Circle className="h-4 w-4" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <p
                className={cn(
                  'text-xs font-semibold',
                  isCurrent ? 'text-primary' : isCompleted ? 'text-success' : 'text-ink-subtle',
                )}
              >
                {stage.label}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-muted">
                {actualTimestamp
                  ? formatOrderDateTime(actualTimestamp)
                  : isCurrent
                    ? 'Current'
                    : 'Pending'}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
