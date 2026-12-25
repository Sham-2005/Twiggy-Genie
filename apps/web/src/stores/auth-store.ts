import { create } from 'zustand';
import type { AuthResponse, AuthUserSummary } from '@twiggy/shared';
import { authApi, configureApiAuth } from '../lib/api-client';
import { queryClient } from '../lib/query-client';

interface AuthState {
  user: AuthUserSummary | null;
  // Access token is kept strictly in memory (never localStorage).
  accessToken: string | null;
  isAuthenticated: boolean;
  isInitialized: boolean;
  needsOnboarding: boolean;
  setSession: (auth: AuthResponse, options?: { needsOnboarding?: boolean }) => void;
  completeOnboarding: () => void;
  clearSession: () => void;
  initializeSession: () => Promise<void>;
  logout: () => Promise<void>;
}

const resetCallbacks = new Set<() => void>();
let inflightInit: Promise<void> | null = null;

export function registerOnLogoutReset(cb: () => void): () => void {
  resetCallbacks.add(cb);
  return () => {
    resetCallbacks.delete(cb);
  };
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  accessToken: null,
  isAuthenticated: false,
  isInitialized: false,
  needsOnboarding: false,

  setSession: (auth, options) => {
    set({
      user: auth.user,
      accessToken: auth.tokens.accessToken,
      isAuthenticated: true,
      isInitialized: true,
      ...(options?.needsOnboarding !== undefined
        ? { needsOnboarding: options.needsOnboarding }
        : {}),
    });
  },

  completeOnboarding: () => {
    set({ needsOnboarding: false });
  },

  clearSession: () => {
    set({
      user: null,
      accessToken: null,
      isAuthenticated: false,
      isInitialized: true,
      needsOnboarding: false,
    });
    queryClient.clear();
    for (const cb of resetCallbacks) cb();
  },

  initializeSession: async () => {
    if (get().isInitialized) return;
    // Deduplicate concurrent mount calls (e.g. React StrictMode) so we never
    // trigger refresh-token reuse revocation against the backend.
    inflightInit ??= (async () => {
      try {
        const auth = await authApi.restoreSession();
        if (auth) {
          get().setSession(auth);
        } else {
          set({
            user: null,
            accessToken: null,
            isAuthenticated: false,
            isInitialized: true,
            needsOnboarding: false,
          });
        }
      } finally {
        inflightInit = null;
      }
    })();
    return inflightInit;
  },

  logout: async () => {
    try {
      await authApi.logout();
    } catch {
      // Clear local session state even if the network/logout call fails.
    } finally {
      get().clearSession();
    }
  },
}));

configureApiAuth({
  getAccessToken: () => useAuthStore.getState().accessToken,
  onTokensRefreshed: (auth) => {
    useAuthStore.getState().setSession(auth);
  },
  onAuthFailure: () => {
    useAuthStore.getState().clearSession();
  },
});
