'use client';

import * as React from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ProductCard } from '@/components/features/catalog/product-card';
import { ProductCardSkeleton } from '@/components/features/catalog/product-card-skeleton';
import { Card, CardContent, CardTitle } from '@/components/ui/card';
import { apiRequest } from '@/lib/api/client';
import type { ProductResponse, ProductListQuery } from '@markethub/contracts';
import type { CategoryResponse } from '@markethub/contracts';

interface ProductListClientProps {
  initialItems: ProductResponse[];
  initialCursor: string | null;
  categories: CategoryResponse[];
  initialSearchParams: {
    q?: string;
    category?: string;
  };
}

export function ProductListClient({
  initialItems,
  initialCursor,
  categories,
  initialSearchParams,
}: ProductListClientProps) {
  const [searchParams, setSearchParams] = React.useState<{
    q?: string;
    category?: string;
  }>({
    q: initialSearchParams.q,
    category: initialSearchParams.category,
  });

  const isInitialQuery =
    searchParams.q === initialSearchParams.q &&
    searchParams.category === initialSearchParams.category;

  const query = useInfiniteQuery({
    queryKey: ['products', searchParams],
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams();
      params.set('limit', '12');
      if (pageParam) params.set('cursor', pageParam);
      if (searchParams.q) params.set('q', searchParams.q);
      if (searchParams.category) params.set('category', searchParams.category);
      return apiRequest<{ items: ProductResponse[]; nextCursor: string | null }>(
        `/catalog/products?${params.toString()}`,
      );
    },
    initialPageParam: (isInitialQuery ? initialCursor : null) as string | null,
    initialData: isInitialQuery
      ? {
          pages: [{ items: initialItems, nextCursor: initialCursor }],
          pageParams: [initialCursor],
        }
      : undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    staleTime: 30_000,
  });

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const q = formData.get('q')?.toString().trim();
    const category = formData.get('category')?.toString().trim();
    setSearchParams({
      q: q || undefined,
      category: category || undefined,
    });
  };

  const handleClear = () => {
    setSearchParams({ q: undefined, category: undefined });
  };

  const allItems = query.data?.pages.flatMap((page) => page.items) ?? [];
  const isError = query.isError;

  return (
    <>
      <form onSubmit={handleSubmit} className="mb-8 flex flex-wrap gap-3" role="search">
        <div className="flex items-center gap-2">
          <Label htmlFor="q" className="text-sm">
            Search
          </Label>
          <Input
            id="q"
            name="q"
            type="search"
            defaultValue={searchParams.q ?? ''}
            placeholder="Search products"
            className="w-64"
          />
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="category" className="text-sm">
            Category
          </Label>
          <select
            id="category"
            name="category"
            defaultValue={searchParams.category ?? ''}
            className="flex h-10 w-48 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <option value="">All categories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit">Filter</Button>
        <Button type="button" variant="outline" onClick={handleClear}>
          Clear
        </Button>
      </form>

      {isError ? (
        <Card>
          <CardContent className="p-8 text-center">
            <CardTitle>Unable to load products</CardTitle>
            <p className="text-muted-foreground mb-4">Please try again.</p>
            <Button onClick={() => query.refetch()}>Try again</Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {query.isPending ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-6">
              {Array.from({ length: 8 }).map((_, i) => (
                <ProductCardSkeleton key={i} />
              ))}
            </div>
          ) : allItems.length > 0 ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-6">
                {allItems.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>

              {query.hasNextPage && (
                <div className="mt-8 flex justify-center">
                  <Button
                    variant="outline"
                    size="lg"
                    onClick={() => query.fetchNextPage()}
                    disabled={query.isFetchingNextPage}
                  >
                    {query.isFetchingNextPage ? 'Loading...' : 'Load more'}
                  </Button>
                </div>
              )}
            </>
          ) : (
            <div className="mt-8 flex flex-col items-center justify-center text-center py-12">
              <p className="text-muted-foreground mb-4">No products found.</p>
              <Link
                href="/"
                className="inline-flex items-center justify-center rounded-lg bg-primary px-6 py-3 text-sm font-medium text-primary-foreground shadow-sm hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                Browse home
              </Link>
            </div>
          )}
        </>
      )}
    </>
  );
}