/**
 * Catalog API methods.
 *
 * Product variants and images are nested on the product detail response.
 * Request bodies are validated against the shared zod schemas from
 * `@markethub/contracts`; the server always re-parses.
 * (AGENTS.md §5.3, §6)
 */
import { apiRequest, errorMessage } from './client';
export { apiRequest, errorMessage };
import type {
  CategoryListResponse,
  CategoryResponse,
  ProductImageResponse,
  ProductListResponse,
  ProductListQuery,
  ProductResponse,
  ProductVariantResponse,
} from '@markethub/contracts';

export interface ProductDetailResponse {
  product: ProductResponse & {
    merchant?: { id: string; name: string; slug: string; status: string } | null;
    variants: ProductVariantResponse[];
    images: ProductImageResponse[];
  };
}

export const catalogApi = {
  listCategories(): Promise<CategoryListResponse> {
    return apiRequest('/catalog/categories', { method: 'GET' });
  },

  getCategory(id: string): Promise<{ category: CategoryResponse }> {
    return apiRequest(`/catalog/categories/${id}`, { method: 'GET' });
  },

  listProducts(
    query: ProductListQuery,
  ): Promise<ProductListResponse> {
    const params = new URLSearchParams();
    if (query.cursor) params.set('cursor', query.cursor);
    if (query.limit !== undefined)
      params.set('limit', String(query.limit));
    if (query.category) params.set('category', query.category);
    if (query.merchant) params.set('merchant', query.merchant);
    if (query.status) params.set('status', query.status);
    if (query.q) params.set('q', query.q);

    return apiRequest(`/catalog/products?${params.toString()}`, {
      method: 'GET',
    });
  },

  listMyProducts(merchantId: string): Promise<ProductListResponse> {
    const params = new URLSearchParams({ merchant: merchantId });
    return apiRequest(`/catalog/products/mine?${params.toString()}`, {
      method: 'GET',
      refreshOn401: true,
    });
  },

  getProductDetail(id: string): Promise<ProductDetailResponse> {
    return apiRequest(`/catalog/products/${id}`, { method: 'GET' });
  },
};

export async function fetchProducts(
  query: ProductListQuery,
): Promise<ProductListResponse> {
  return catalogApi.listProducts(query);
}

export async function fetchProduct(id: string): Promise<ProductDetailResponse> {
  return catalogApi.getProductDetail(id);
}
