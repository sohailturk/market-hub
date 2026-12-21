'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { catalogApi } from '@/lib/api/catalog';
import { keys } from '../keys';
import type { ProductListQuery } from '@markethub/contracts';

/**
 * Hook for the public product list with cursor pagination.
 * Filters live in the URL (via nuqs at the page level); this hook owns the
 * TanStack Query caching and invalidation (AGENTS.md §5.4).
 */
export function useProductList(query: ProductListQuery) {
  return useQuery({
    queryKey: keys.products.list(query),
    queryFn: () => catalogApi.listProducts(query),
    staleTime: 5 * 60 * 1000,
    retry: 1,
    placeholderData: (previous) => previous,
  });
}

/**
 * Hook for a single product detail by slug.
 */
export function useProduct(slug: string) {
  return useQuery({
    queryKey: keys.products.detail(slug),
    queryFn: () => catalogApi.getProductDetail(slug),
    staleTime: 5 * 60 * 1000,
    retry: 1,
    enabled: !!slug,
  });
}

/**
 * Hook that returns a function to invalidate product queries after a product
 * change (merchant edits). Call within a component or hook.
 * (AGENTS.md §5.4)
 */
export function useInvalidateProducts() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: keys.products.all });
  };
}
