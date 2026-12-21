/**
 * File upload API methods. Shapes come from shared contracts (issue #71).
 */
import { apiRequest, errorMessage } from './client';
export { apiRequest, errorMessage };
import type {
  PresignUploadInput,
  PresignUploadResponse,
  FileListQuery,
  FileListResponse,
  FileAssetResponse,
} from '@markethub/contracts';

export type { FileAssetResponse };

export interface PresignUploadResult extends PresignUploadResponse {
  fileAsset?: FileAssetResponse;
}

function queryString(query: FileListQuery): string {
  const params = new URLSearchParams();
  if (query.cursor) params.set('cursor', query.cursor);
  if (query.limit) params.set('limit', String(query.limit));
  if (query.merchant) params.set('merchant', query.merchant);
  if (query.status) params.set('status', query.status);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export const filesApi = {
  presignUpload(input: PresignUploadInput): Promise<PresignUploadResult> {
    return apiRequest('/files/presign', {
      method: 'POST',
      body: input,
      refreshOn401: true,
    });
  },

  completeUpload(fileAssetId: string): Promise<{ fileAsset: FileAssetResponse; variants?: Record<string, unknown> }> {
    return apiRequest(`/files/${fileAssetId}/complete`, {
      method: 'POST',
      body: { fileAssetId },
      refreshOn401: true,
    });
  },

  listFiles(query: FileListQuery): Promise<FileListResponse> {
    return apiRequest(`/files${queryString(query)}`, {
      method: 'GET',
      refreshOn401: true,
    });
  },

  getFileUrl(fileAssetId: string): Promise<{ url: string }> {
    return apiRequest(`/files/${fileAssetId}/url`, {
      method: 'GET',
      refreshOn401: true,
    });
  },
};
