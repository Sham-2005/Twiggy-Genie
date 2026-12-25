import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CartDto } from '@twiggy/shared';
import { ApiClientError, cartApi } from './api-client';
import { useAuthStore } from '../stores/auth-store';
import { useCartStore } from '../stores/cart-store';
import { useUiStore } from '../stores/ui-store';

export const CART_QUERY_KEY = ['cart'] as const;

export function formatPaise(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function useCartQuery() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const setItemCount = useCartStore((s) => s.setItemCount);

  const query = useQuery({
    queryKey: CART_QUERY_KEY,
    enabled: isAuthenticated,
    queryFn: ({ signal }) => cartApi.getCart(signal),
    staleTime: 15_000,
  });

  useEffect(() => {
    if (query.data) {
      setItemCount(query.data.itemCount);
    }
  }, [query.data, setItemCount]);

  return query;
}

export interface AddToCartVariables {
  dishId: string;
  dishName?: string | undefined;
  restaurantName?: string | undefined;
  quantity: number;
  notes?: string | undefined;
  replaceCart?: boolean | undefined;
}

export function useCartMutations() {
  const queryClient = useQueryClient();
  const setItemCount = useCartStore((s) => s.setItemCount);
  const setPendingRestaurantConflict = useCartStore((s) => s.setPendingRestaurantConflict);
  const pushToast = useUiStore((s) => s.pushToast);

  const syncCartCache = (cart: CartDto) => {
    queryClient.setQueryData(CART_QUERY_KEY, cart);
    setItemCount(cart.itemCount);
  };

  const addItem = useMutation({
    mutationFn: (vars: AddToCartVariables) =>
      cartApi.addItem({
        dishId: vars.dishId,
        quantity: vars.quantity,
        ...(vars.notes !== undefined ? { notes: vars.notes } : {}),
        ...(vars.replaceCart !== undefined ? { replaceCart: vars.replaceCart } : {}),
      }),
    onSuccess: (cart, vars) => {
      syncCartCache(cart);
      setPendingRestaurantConflict(null);
      pushToast({
        title: vars.replaceCart ? 'Cart replaced' : 'Added to cart',
        ...(vars.dishName ? { description: `${vars.dishName} (×${vars.quantity})` } : {}),
        variant: 'success',
      });
    },
    onError: (err, vars) => {
      if (err instanceof ApiClientError && err.code === 'CART_RESTAURANT_CONFLICT') {
        const currentCart = queryClient.getQueryData<CartDto>(CART_QUERY_KEY);
        const details = err.details ?? {};
        const currentRestaurantId =
          typeof details.currentRestaurantId === 'string'
            ? details.currentRestaurantId
            : (currentCart?.restaurantId ?? '');
        const requestedRestaurantId =
          typeof details.requestedRestaurantId === 'string' ? details.requestedRestaurantId : '';

        setPendingRestaurantConflict({
          currentRestaurantId,
          currentRestaurantName: currentCart?.restaurantName ?? undefined,
          requestedRestaurantId,
          requestedRestaurantName: vars.restaurantName,
          dishId: vars.dishId,
          dishName: vars.dishName,
          quantity: vars.quantity,
          notes: vars.notes,
        });
        return;
      }

      pushToast({
        title: 'Could not add to cart',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
  });

  const updateItem = useMutation({
    mutationFn: (vars: { itemId: string; quantity: number; notes?: string }) =>
      cartApi.updateItem(vars.itemId, {
        quantity: vars.quantity,
        ...(vars.notes !== undefined ? { notes: vars.notes } : {}),
      }),
    onSuccess: (cart, vars) => {
      syncCartCache(cart);
      if (vars.quantity === 0) {
        pushToast({ title: 'Item removed from cart', variant: 'info' });
      }
    },
    onError: (err) => {
      void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY });
      pushToast({
        title: 'Could not update item',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
  });

  const removeItem = useMutation({
    mutationFn: (itemId: string) => cartApi.removeItem(itemId),
    onSuccess: (cart) => {
      syncCartCache(cart);
      pushToast({ title: 'Item removed from cart', variant: 'info' });
    },
    onError: (err) => {
      void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY });
      pushToast({
        title: 'Could not remove item',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
  });

  const clearCart = useMutation({
    mutationFn: () => cartApi.clearCart(),
    onSuccess: (cart) => {
      syncCartCache(cart);
      pushToast({ title: 'Cart cleared', variant: 'info' });
    },
    onError: (err) => {
      void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY });
      pushToast({
        title: 'Could not clear cart',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
  });

  return { addItem, updateItem, removeItem, clearCart };
}
