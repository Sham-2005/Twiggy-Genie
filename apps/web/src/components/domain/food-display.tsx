import { AlertTriangle, Clock, Leaf, Star } from 'lucide-react';
import type { VegTypeDto } from '@twiggy/shared';
import { cn } from '../../lib/cn';
import { Badge } from '../ui/primitives';

export function PriceDisplay({
  rupees,
  paise,
  className,
}: {
  rupees?: number;
  paise?: number;
  className?: string;
}) {
  const formatted =
    paise !== undefined
      ? (paise / 100).toFixed(2).replace(/\.00$/, '')
      : (rupees ?? 0).toLocaleString('en-IN');

  return <span className={cn('font-semibold text-ink tabular-nums', className)}>₹{formatted}</span>;
}

export function RatingDisplay({ rating, className }: { rating: number; className?: string }) {
  return (
    <span
      aria-label={`Rated ${rating.toFixed(1)} out of 5`}
      className={cn(
        'inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-xs font-semibold text-success tabular-nums',
        className,
      )}
    >
      <Star className="h-3 w-3 fill-current" aria-hidden="true" />
      {rating.toFixed(1)}
    </span>
  );
}

export function EtaDisplay({ minutes, className }: { minutes: number; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-xs font-medium text-ink-muted tabular-nums',
        className,
      )}
    >
      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
      {minutes} min
    </span>
  );
}

export function DietaryBadge({
  vegType,
  jainFriendly = false,
}: {
  vegType: VegTypeDto;
  jainFriendly?: boolean;
}) {
  if (vegType === 'VEG') {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="success">
          <Leaf className="h-3 w-3" aria-hidden="true" />
          Veg
        </Badge>
        {jainFriendly ? <Badge variant="lime">Jain</Badge> : null}
      </div>
    );
  }
  if (vegType === 'EGG') {
    return <Badge variant="warning">Egg</Badge>;
  }
  return <Badge variant="danger">Non-Veg</Badge>;
}

export function AllergenWarning({
  allergens,
  className,
}: {
  allergens: { code: string; label: string }[];
  className?: string;
}) {
  if (allergens.length === 0) return null;
  return (
    <div
      role="note"
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg border border-warning/25 bg-warning-soft px-2.5 py-1 text-xs font-medium text-warning',
        className,
      )}
    >
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Contains: {allergens.map((a) => a.label).join(', ')}</span>
    </div>
  );
}
