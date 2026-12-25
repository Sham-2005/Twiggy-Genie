import { create } from 'zustand';
import type { UserProfileDto } from '@twiggy/shared';
import { registerOnLogoutReset } from './auth-store';

interface ProfileState {
  activeAddressId: string | null;
  profileSnapshot: Pick<
    UserProfileDto,
    'preferredCity' | 'cuisinePreferences' | 'budgetMax'
  > | null;
  setActiveAddressId: (addressId: string | null) => void;
  syncProfileSummary: (profile: UserProfileDto | null) => void;
  reset: () => void;
}

export const useProfileStore = create<ProfileState>((set) => ({
  activeAddressId: null,
  profileSnapshot: null,
  setActiveAddressId: (activeAddressId) => {
    set({ activeAddressId });
  },
  syncProfileSummary: (profile) => {
    set(
      profile
        ? {
            activeAddressId: profile.defaultAddressId ?? profile.addresses[0]?.id ?? null,
            profileSnapshot: {
              preferredCity: profile.preferredCity,
              cuisinePreferences: profile.cuisinePreferences,
              budgetMax: profile.budgetMax,
            },
          }
        : { activeAddressId: null, profileSnapshot: null },
    );
  },
  reset: () => {
    set({ activeAddressId: null, profileSnapshot: null });
  },
}));

registerOnLogoutReset(() => {
  useProfileStore.getState().reset();
});
