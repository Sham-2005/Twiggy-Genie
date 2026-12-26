import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FavoriteIdsDto } from '@twiggy/shared';
import { ApiClientError, favoritesApi } from './api-client';
import { useAuthStore } from '../stores/auth-store';
import { useUiStore } from '../stores/ui-store';

export const FAVORITES_QUERY_KEY = ['favorites'] as const;
export const FAVORITE_IDS_QUERY_KEY = ['favorites', 'ids'] as const;

export function useFavoriteIdsQuery() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const query = useQuery({
    queryKey: FAVORITE_IDS_QUERY_KEY,
    enabled: isAuthenticated,
    queryFn: ({ signal }) => favoritesApi.getIds(signal),
    staleTime: 30_000,
  });

  const dishIdSet = useMemo(() => new Set(query.data?.dishIds ?? []), [query.data?.dishIds]);
  const restaurantIdSet = useMemo(
    () => new Set(query.data?.restaurantIds ?? []),
    [query.data?.restaurantIds],
  );

  return { ...query, dishIdSet, restaurantIdSet };
}

export function useFavoriteDishesQuery(page = 1, limit = 12) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  return useQuery({
    queryKey: [...FAVORITES_QUERY_KEY, 'dishes', { page, limit }] as const,
    enabled: isAuthenticated,
    queryFn: ({ signal }) => favoritesApi.listDishes({ page, limit }, signal),
    staleTime: 15_000,
  });
}

export function useFavoriteRestaurantsQuery(page = 1, limit = 12) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  return useQuery({
    queryKey: [...FAVORITES_QUERY_KEY, 'restaurants', { page, limit }] as const,
    enabled: isAuthenticated,
    queryFn: ({ signal }) => favoritesApi.listRestaurants({ page, limit }, signal),
    staleTime: 15_000,
  });
}

export function useFavoriteMutations() {
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);

  const pendingDishesRef = useRef(new Set<string>());
  const pendingRestaurantsRef = useRef(new Set<string>());
  const [pendingDishIds, setPendingDishIds] = useState<string[]>([]);
  const [pendingRestaurantIds, setPendingRestaurantIds] = useState<string[]>([]);

  const syncIdsAfterDishChange = (dishId: string, saved: boolean) => {
    queryClient.setQueryData<FavoriteIdsDto>(FAVORITE_IDS_QUERY_KEY, (prev) => {
      const current = new Set(prev?.dishIds ?? []);
      if (saved) current.add(dishId);
      else current.delete(dishId);
      return {
        dishIds: [...current],
        restaurantIds: prev?.restaurantIds ?? [],
      };
    });
    void queryClient.invalidateQueries({ queryKey: FAVORITES_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
  };

  const syncIdsAfterRestaurantChange = (restaurantId: string, saved: boolean) => {
    queryClient.setQueryData<FavoriteIdsDto>(FAVORITE_IDS_QUERY_KEY, (prev) => {
      const current = new Set(prev?.restaurantIds ?? []);
      if (saved) current.add(restaurantId);
      else current.delete(restaurantId);
      return {
        dishIds: prev?.dishIds ?? [],
        restaurantIds: [...current],
      };
    });
    void queryClient.invalidateQueries({ queryKey: FAVORITES_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
  };

  const addDishMutation = useMutation({
    mutationFn: (dishId: string) => favoritesApi.addDish(dishId),
    onSuccess: (item) => {
      // Update state strictly after backend confirmation (never optimistically).
      syncIdsAfterDishChange(item.dishId, true);
      pushToast({
        title: 'Saved to favorites',
        description: item.dish.name,
        variant: 'success',
      });
    },
    onError: (err) => {
      pushToast({
        title: 'Could not save favorite',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
    onSettled: (_data, _err, dishId) => {
      pendingDishesRef.current.delete(dishId);
      setPendingDishIds([...pendingDishesRef.current]);
    },
  });

  const removeDishMutation = useMutation({
    mutationFn: (dishId: string) => favoritesApi.removeDish(dishId),
    onSuccess: (res) => {
      syncIdsAfterDishChange(res.dishId, false);
      pushToast({ title: 'Removed from favorites', variant: 'info' });
    },
    onError: (err) => {
      pushToast({
        title: 'Could not remove favorite',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
    onSettled: (_data, _err, dishId) => {
      pendingDishesRef.current.delete(dishId);
      setPendingDishIds([...pendingDishesRef.current]);
    },
  });

  const addRestaurantMutation = useMutation({
    mutationFn: (restaurantId: string) => favoritesApi.addRestaurant(restaurantId),
    onSuccess: (item) => {
      syncIdsAfterRestaurantChange(item.restaurantId, true);
      pushToast({
        title: 'Saved to favorites',
        description: item.restaurant.name,
        variant: 'success',
      });
    },
    onError: (err) => {
      pushToast({
        title: 'Could not save restaurant',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
    onSettled: (_data, _err, restaurantId) => {
      pendingRestaurantsRef.current.delete(restaurantId);
      setPendingRestaurantIds([...pendingRestaurantsRef.current]);
    },
  });

  const removeRestaurantMutation = useMutation({
    mutationFn: (restaurantId: string) => favoritesApi.removeRestaurant(restaurantId),
    onSuccess: (res) => {
      syncIdsAfterRestaurantChange(res.restaurantId, false);
      pushToast({ title: 'Removed from favorites', variant: 'info' });
    },
    onError: (err) => {
      pushToast({
        title: 'Could not remove restaurant',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
    onSettled: (_data, _err, restaurantId) => {
      pendingRestaurantsRef.current.delete(restaurantId);
      setPendingRestaurantIds([...pendingRestaurantsRef.current]);
    },
  });

  const toggleDish = (dishId: string, currentlyFavorite: boolean) => {
    if (pendingDishesRef.current.has(dishId)) return;
    pendingDishesRef.current.add(dishId);
    setPendingDishIds([...pendingDishesRef.current]);
    if (currentlyFavorite) {
      removeDishMutation.mutate(dishId);
    } else {
      addDishMutation.mutate(dishId);
    }
  };

  const toggleRestaurant = (restaurantId: string, currentlyFavorite: boolean) => {
    if (pendingRestaurantsRef.current.has(restaurantId)) return;
    pendingRestaurantsRef.current.add(restaurantId);
    setPendingRestaurantIds([...pendingRestaurantsRef.current]);
    if (currentlyFavorite) {
      removeRestaurantMutation.mutate(restaurantId);
    } else {
      addRestaurantMutation.mutate(restaurantId);
    }
  };

  return {
    toggleDish,
    toggleRestaurant,
    isDishBusy: (dishId: string) => pendingDishIds.includes(dishId),
    isRestaurantBusy: (restaurantId: string) => pendingRestaurantIds.includes(restaurantId),
    isPending:
      addDishMutation.isPending ||
      removeDishMutation.isPending ||
      addRestaurantMutation.isPending ||
      removeRestaurantMutation.isPending,
  };
}
