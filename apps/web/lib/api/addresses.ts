/**
 * Address API methods (M7). Addresses belong to the signed-in customer;
 * the server derives ownership from the httpOnly session cookie.
 */
import { apiRequest } from './client';
import type {
  AddressResponse,
  CreateAddressInput,
  UpdateAddressInput,
} from '@markethub/contracts';

export const addressesApi = {
  list(): Promise<{ items: AddressResponse[] }> {
    return apiRequest('/addresses', { method: 'GET', refreshOn401: true });
  },

  create(body: CreateAddressInput): Promise<{ address: AddressResponse }> {
    return apiRequest('/addresses', {
      method: 'POST',
      body,
      refreshOn401: true,
    });
  },

  update(
    id: string,
    body: UpdateAddressInput,
  ): Promise<{ address: AddressResponse }> {
    return apiRequest(`/addresses/${id}`, {
      method: 'PATCH',
      body,
      refreshOn401: true,
    });
  },

  remove(id: string): Promise<{ deleted: boolean }> {
    return apiRequest(`/addresses/${id}`, {
      method: 'DELETE',
      refreshOn401: true,
    });
  },
};
