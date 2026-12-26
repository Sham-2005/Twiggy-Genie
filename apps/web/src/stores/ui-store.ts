import { create } from 'zustand';
import { registerOnLogoutReset } from './auth-store';

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

interface UiState {
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  toasts: ToastItem[];
  toggleSidebar: () => void;
  setMobileNavOpen: (open: boolean) => void;
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
}

let toastSeq = 1;
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: false,
  mobileNavOpen: false,
  toasts: [],
  toggleSidebar: () => {
    set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed }));
  },
  setMobileNavOpen: (mobileNavOpen) => {
    set({ mobileNavOpen });
  },
  pushToast: (toast) => {
    const id = `toast-${toastSeq++}`;
    set((s) => {
      const kept = s.toasts.slice(-3);
      return { toasts: [...kept, { ...toast, id }] };
    });
    const delayMs = toast.variant === 'error' || toast.variant === 'warning' ? 7000 : 5000;
    const timer = setTimeout(() => {
      toastTimers.delete(id);
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, delayMs);
    toastTimers.set(id, timer);
  },
  dismissToast: (id) => {
    const timer = toastTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimers.delete(id);
    }
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
  clearToasts: () => {
    for (const timer of toastTimers.values()) {
      clearTimeout(timer);
    }
    toastTimers.clear();
    set({ toasts: [] });
  },
}));

registerOnLogoutReset(() => {
  const ui = useUiStore.getState();
  ui.setMobileNavOpen(false);
  ui.clearToasts();
});
