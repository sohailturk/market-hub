'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { cartApi } from '@/lib/api/cart';
import { keys } from '../keys';
import type {
  AddToCartInput,
  UpdateCartItemInput,
  MergeCartInput,
  CartWithItems,
} from '@markethub/contracts';

function scopeOf(guestToken?: string): string {
  return guestToken ?? 'session';
}

/**
 * Hook for the current cart. The query key is scoped by identity (guest
 * token or session) so guest and user carts never collide in cache.
 */
export function useCart(
  guestToken?: string,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: keys.cart.detail(scopeOf(guestToken)),
    queryFn: () => cartApi.getCart(guestToken),
    staleTime: 30 * 1000,
    retry: 1,
    enabled: options.enabled ?? true,
  });
}

/**
 * Add to cart. Optimistic update is immutable (new objects), cancels the
 * scoped query, rolls back with a toast on error, invalidates on settle.
 */
export function useAddToCart(guestToken?: string) {
  const queryClient = useQueryClient();
  const key = keys.cart.detail(scopeOf(guestToken));
  return useMutation({
    mutationFn: (body: AddToCartInput) => cartApi.addItem(body, guestToken),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<CartWithItems>(key);
      return { previous, key };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(ctx.key, ctx.previous);
      toast.error('Could not add that item to your cart.');
    },
    onSettled: (_data, _err, _vars, ctx) => {
      void queryClient.invalidateQueries({ queryKey: ctx?.key ?? key });
    },
  });
}

export function useUpdateCartItem(guestToken?: string) {
  const queryClient = useQueryClient();
  const key = keys.cart.detail(scopeOf(guestToken));
  return useMutation({
    mutationFn: ({ variantId, quantity }: { variantId: string; quantity: number }) =>
      cartApi.updateItem(variantId, { quantity }, guestToken),
    onMutate: async ({ variantId, quantity }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<CartWithItems>(key);
      if (previous) {
        queryClient.setQueryData<CartWithItems>(key, {
          ...previous,
          items: previous.items.map((item) =>
            item.variantId === variantId ? { ...item, quantity } : item,
          ),
        });
      }
      return { previous, key };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(ctx.key, ctx.previous);
      toast.error('Could not update your cart.');
    },
    onSettled: (_data, _err, _vars, ctx) => {
      void queryClient.invalidateQueries({ queryKey: ctx?.key ?? key });
    },
  });
}

export function useRemoveCartItem(guestToken?: string) {
  const queryClient = useQueryClient();
  const key = keys.cart.detail(scopeOf(guestToken));
  return useMutation({
    mutationFn: (variantId: string) => cartApi.removeItem(variantId, guestToken),
    onMutate: async (variantId) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<CartWithItems>(key);
      if (previous) {
        queryClient.setQueryData<CartWithItems>(key, {
          ...previous,
          items: previous.items.filter((item) => item.variantId !== variantId),
        });
      }
      return { previous, key };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(ctx.key, ctx.previous);
      toast.error('Could not remove that item.');
    },
    onSettled: (_data, _err, _vars, ctx) => {
      void queryClient.invalidateQueries({ queryKey: ctx?.key ?? key });
    },
  });
}

export function useMergeCart() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: MergeCartInput) => cartApi.mergeCart(body),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: keys.cart.all });
    },
  });
}

export type { UpdateCartItemInput };
