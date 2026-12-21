/**
 * Checkout and order-read API methods (M7).
 *
 * Checkout sends only an addressId plus the Idempotency-Key header; prices
 * and totals are recomputed on the server. The same key is reused for every
 * retry of one attempt so a double submit returns the stored order instead
 * of creating a second one.
 */
import { apiRequest } from './client';
import type { CheckoutResponse, OrderListResponse } from '@markethub/contracts';

export const checkoutApi = {
  checkout(
    addressId: string,
    idempotencyKey: string,
  ): Promise<{ order: CheckoutResponse }> {
    return apiRequest('/checkout', {
      method: 'POST',
      body: { addressId },
      idempotencyKey,
      refreshOn401: true,
    });
  },

  getOrder(orderId: string): Promise<{ order: CheckoutResponse }> {
    return apiRequest(`/orders/${orderId}`, {
      method: 'GET',
      refreshOn401: true,
    });
  },

  listOrders(cursor?: string): Promise<OrderListResponse> {
    const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    return apiRequest(`/orders${qs}`, { method: 'GET', refreshOn401: true });
  },
};
