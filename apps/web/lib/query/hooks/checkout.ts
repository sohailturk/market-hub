'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addressesApi } from '@/lib/api/addresses';
import { checkoutApi } from '@/lib/api/checkout';
import { keys } from '../keys';
import type { CreateAddressInput } from '@markethub/contracts';

/** The signed-in customer's saved addresses (default first). */
export function useAddresses(enabled = true) {
  return useQuery({
    queryKey: keys.addresses.all,
    queryFn: () => addressesApi.list(),
    staleTime: 30 * 1000,
    retry: 1,
    enabled,
  });
}

export function useCreateAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAddressInput) => addressesApi.create(body),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: keys.addresses.all });
    },
  });
}

/**
 * Place an order. The caller owns the Idempotency-Key: it is generated once
 * per attempt and reused across retries so a double submit replays the
 * stored order instead of creating a second one.
 */
export function useCheckout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { addressId: string; idempotencyKey: string }) =>
      checkoutApi.checkout(vars.addressId, vars.idempotencyKey),
    retry: 0,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: keys.cart.detail() });
      queryClient.invalidateQueries({ queryKey: keys.orders.all });
    },
  });
}

/** The signed-in customer's orders, newest first (M8 order history). */
export function useOrders(enabled = true, cursor?: string) {
  return useQuery({
    queryKey: [...keys.orders.all, cursor ?? ''] as const,
    queryFn: () => checkoutApi.listOrders(cursor),
    enabled,
    staleTime: 30 * 1000,
    retry: 1,
  });
}

/** One of the customer's orders with merchant orders and payment summary. */
export function useOrder(orderId: string | null) {
  return useQuery({
    queryKey: keys.orders.detail(orderId ?? ''),
    queryFn: () => checkoutApi.getOrder(orderId as string),
    enabled: !!orderId,
    staleTime: 30 * 1000,
    refetchInterval: (query) => {
      const status = (query.state.data as { order?: { status?: string } } | undefined)?.order?.status;
      return status === 'PENDING_PAYMENT' ? 5000 : false;
    },
    retry: 1,
  });
}
