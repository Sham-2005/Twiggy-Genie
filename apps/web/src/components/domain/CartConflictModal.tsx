import { AlertTriangle } from 'lucide-react';
import { useCartMutations } from '../../lib/use-cart';
import { useCartStore } from '../../stores/cart-store';
import { Button } from '../ui/primitives';
import { Modal } from '../ui/overlays';

export function CartConflictModal() {
  const conflict = useCartStore((s) => s.pendingRestaurantConflict);
  const setConflict = useCartStore((s) => s.setPendingRestaurantConflict);
  const { addItem } = useCartMutations();

  const handleClose = () => {
    if (addItem.isPending) return;
    setConflict(null);
  };

  const handleReplace = () => {
    if (!conflict) return;
    addItem.mutate({
      dishId: conflict.dishId,
      dishName: conflict.dishName,
      restaurantName: conflict.requestedRestaurantName,
      quantity: conflict.quantity,
      notes: conflict.notes,
      replaceCart: true,
    });
  };

  return (
    <Modal open={Boolean(conflict)} onClose={handleClose} title="Replace cart items?">
      {conflict ? (
        <div className="space-y-4">
          <div
            role="alert"
            className="flex items-start gap-3 rounded-2xl border border-warning/30 bg-warning-soft p-3.5 text-xs leading-relaxed text-warning"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              A cart can contain items from only one restaurant at a time. Your cart currently has
              items from <strong>{conflict.currentRestaurantName ?? 'another restaurant'}</strong>.
            </p>
          </div>

          <p className="text-sm text-ink-muted">
            Would you like to clear your current cart and add{' '}
            <strong>{conflict.dishName ?? 'this item'}</strong> (×{conflict.quantity}) from{' '}
            <strong>{conflict.requestedRestaurantName ?? 'the new restaurant'}</strong>?
          </p>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <Button variant="outline" disabled={addItem.isPending} onClick={handleClose}>
              Keep current cart
            </Button>
            <Button variant="danger" loading={addItem.isPending} onClick={handleReplace}>
              Replace cart
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
