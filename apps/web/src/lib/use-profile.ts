import { useQuery } from '@tanstack/react-query';
import { usersApi } from './api-client';

export function useUserProfileSummary() {
  const query = useQuery({
    queryKey: ['profile'],
    queryFn: ({ signal }) => usersApi.getProfile(signal),
    staleTime: 60_000,
  });

  const profile = query.data;
  const savedAllergyCodes = profile ? profile.allergies.map((a) => a.code.toLowerCase()) : [];
  const savedDietaryCodes = profile
    ? profile.dietaryPreferences.map((d) => d.code.toLowerCase())
    : [];
  const defaultAddress = profile
    ? (profile.addresses.find((a) => a.id === profile.defaultAddressId) ??
      profile.addresses.find((a) => a.isDefault) ??
      profile.addresses[0] ??
      null)
    : null;
  const defaultCoords =
    defaultAddress && defaultAddress.lat !== null && defaultAddress.lng !== null
      ? { lat: defaultAddress.lat, lng: defaultAddress.lng }
      : null;

  return {
    ...query,
    profile,
    savedAllergyCodes,
    savedDietaryCodes,
    defaultAddress,
    defaultCoords,
  };
}
