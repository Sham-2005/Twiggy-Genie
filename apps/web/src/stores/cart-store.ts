import { create } from 'zustand';
import { registerOnLogoutReset } from './auth-store';

export interface PendingRestaurantConflict {
  currentRestaurantId: string;
  currentRestaurantName?: string | undefined;
  requestedRestaurantId: string;
  requestedRestaurantName?: string | undefined;
  dishId: string;
  dishName?: string | undefined;
  quantity: number;
  notes?: string | undefined;
}

interface CartUiState {
  isDrawerOpen: boolean;
  lastKnownItemCount: number;
  pendingRestaurantConflict: PendingRestaurantConflict | null;
  setDrawerOpen: (open: boolean) => void;
  setItemCount: (count: number) => void;
  setPendingRestaurantConflict: (conflict: PendingRestaurantConflict | null) => void;
  reset: () => void;
}

export const useCartStore = create<CartUiState>((set) => ({
  isDrawerOpen: false,
  lastKnownItemCount: 0,
  pendingRestaurantConflict: null,
  setDrawerOpen: (isDrawerOpen) => {
    set({ isDrawerOpen });
  },
  setItemCount: (lastKnownItemCount) => {
    set({ lastKnownItemCount });
  },
  setPendingRestaurantConflict: (pendingRestaurantConflict) => {
    set({ pendingRestaurantConflict });
  },
  reset: () => {
    set({ isDrawerOpen: false, lastKnownItemCount: 0, pendingRestaurantConflict: null });
  },
}));

registerOnLogoutReset(() => {
  useCartStore.getState().reset();
});
