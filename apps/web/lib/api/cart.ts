/**
 * Cart API methods (M6). Types come from the shared contracts package;
 * no hand-written shapes (frontend rules §5.3, issue #21).
 */
import { apiRequest, errorMessage } from './client';
export { apiRequest, errorMessage };
import type {
  AddToCartInput,
  UpdateCartItemInput,
  MergeCartInput,
  CartWithItems,
  CartItemWithVariant,
} from '@markethub/contracts';

export type { CartWithItems, CartItemWithVariant };

function guestHeaders(guestToken?: string): Record<string, string> {
  return guestToken ? { 'X-Guest-Token': guestToken } : {};
}

export const cartApi = {
  /** Server-issued opaque guest token (never generated client-side). */
  issueGuestToken(): Promise<{ guestToken: string }> {
    return apiRequest('/cart/guest-token', { method: 'POST' });
  },

  getCart(guestToken?: string): Promise<CartWithItems> {
    return apiRequest('/cart', {
      method: 'GET',
      headers: guestHeaders(guestToken),
      refreshOn401: true,
    });
  },

  addItem(
    body: AddToCartInput,
    guestToken?: string,
  ): Promise<{ cartItem: CartItemWithVariant }> {
    return apiRequest('/cart/items', {
      method: 'POST',
      body,
      headers: guestHeaders(guestToken),
      refreshOn401: true,
    });
  },

  updateItem(
    variantId: string,
    body: UpdateCartItemInput,
    guestToken?: string,
  ): Promise<{ cartItem: CartItemWithVariant }> {
    return apiRequest(`/cart/items/${variantId}`, {
      method: 'PATCH',
      body,
      headers: guestHeaders(guestToken),
      refreshOn401: true,
    });
  },

  removeItem(variantId: string, guestToken?: string): Promise<{ removed: boolean }> {
    return apiRequest(`/cart/items/${variantId}`, {
      method: 'DELETE',
      headers: guestHeaders(guestToken),
      refreshOn401: true,
    });
  },

  mergeCart(
    body: MergeCartInput,
  ): Promise<{ cart: CartWithItems; merged: number }> {
    return apiRequest('/cart/merge', {
      method: 'POST',
      body,
      refreshOn401: true,
    });
  },
};
