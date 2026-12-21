/**
 * Merchant API methods.
 *
 * Request bodies are validated against the shared zod schemas from
 * `@markethub/contracts`; the server always re-parses.
 * (AGENTS.md §5.3, §6)
 */
import {
  apiRequest,
  errorMessage,
} from './client';
export { apiRequest, errorMessage };
import type {
  CreateMerchantInput,
  MerchantResponse,
  MerchantMemberResponse,
  ReviewMerchantInput,
  AddMerchantMemberInput,
  UpdateMerchantMemberInput,
} from '@markethub/contracts';

export interface MerchantListResponse {
  merchants: MerchantResponse[];
}

export interface MerchantDetailResponse {
  merchant: MerchantResponse;
}

export interface MerchantMembersResponse {
  members: MerchantMemberResponse[];
}

export interface MerchantMemberDetailResponse {
  member: MerchantMemberResponse;
}

export const merchantApi = {
  createMerchant(input: CreateMerchantInput): Promise<MerchantDetailResponse> {
    return apiRequest('/merchants', {
      method: 'POST',
      body: input,
      refreshOn401: true,
    });
  },

  listMyMerchants(): Promise<MerchantListResponse> {
    return apiRequest('/merchants/me', { method: 'GET', refreshOn401: true });
  },

  /** Admin-only listing of every merchant (separate from /me, issue #54). */
  listAllMerchants(): Promise<MerchantListResponse> {
    return apiRequest('/merchants', { method: 'GET', refreshOn401: true });
  },

  getMerchant(id: string): Promise<MerchantDetailResponse> {
    return apiRequest(`/merchants/${id}`, {
      method: 'GET',
      refreshOn401: true,
    });
  },

  updateMerchant(
    id: string,
    input: Partial<CreateMerchantInput>,
  ): Promise<MerchantDetailResponse> {
    return apiRequest(`/merchants/${id}`, {
      method: 'PATCH',
      body: input,
      refreshOn401: true,
    });
  },

  reviewMerchant(
    id: string,
    input: ReviewMerchantInput,
  ): Promise<MerchantDetailResponse> {
    return apiRequest(`/merchants/${id}/review`, {
      method: 'POST',
      body: input,
      refreshOn401: true,
    });
  },

  getMerchantMembers(id: string): Promise<MerchantMembersResponse> {
    return apiRequest(`/merchants/${id}/members`, {
      method: 'GET',
      refreshOn401: true,
    });
  },

  addMerchantMember(
    id: string,
    input: AddMerchantMemberInput,
  ): Promise<MerchantMemberDetailResponse> {
    return apiRequest(`/merchants/${id}/members`, {
      method: 'POST',
      body: input,
      refreshOn401: true,
    });
  },

  updateMerchantMember(
    id: string,
    memberId: string,
    input: UpdateMerchantMemberInput,
  ): Promise<MerchantMemberDetailResponse> {
    return apiRequest(`/merchants/${id}/members/${memberId}`, {
      method: 'PATCH',
      body: input,
      refreshOn401: true,
    });
  },

  removeMerchantMember(id: string, memberId: string): Promise<void> {
    return apiRequest(`/merchants/${id}/members/${memberId}`, {
      method: 'DELETE',
      refreshOn401: true,
    }).then(() => undefined);
  },
};
