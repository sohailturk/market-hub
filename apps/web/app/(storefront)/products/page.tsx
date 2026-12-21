import { serverApiRequest } from '@/lib/api/server';
import type {
  CategoryListResponse,
  CategoryResponse,
  ProductListResponse,
  ProductResponse,
} from '@markethub/contracts';
import { ProductListClient } from './product-list-client';

async function getCategories(): Promise<CategoryResponse[]> {
  try {
    const data = await serverApiRequest<CategoryListResponse>(
      '/catalog/categories',
    );
    return data.items ?? [];
  } catch {
    return [];
  }
}

async function getInitialProducts(
  searchParams: Promise<{ cursor?: string; limit?: string; q?: string; category?: string }>,
): Promise<{ items: ProductResponse[]; nextCursor: string | null } | null> {
  const resolvedParams = await searchParams;
  const params = new URLSearchParams();
  params.set('limit', '12');
  if (resolvedParams.cursor) params.set('cursor', resolvedParams.cursor);
  if (resolvedParams.q) params.set('q', resolvedParams.q);
  if (resolvedParams.category) params.set('category', resolvedParams.category);

  try {
    return await serverApiRequest<ProductListResponse>(
      `/catalog/products?${params.toString()}`,
    );
  } catch {
    return null;
  }
}

export default async function ProductsListPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string; limit?: string; q?: string; category?: string }>;
}) {
  const resolvedParams = await searchParams;
  const [categories, initialData] = await Promise.all([
    getCategories(),
    getInitialProducts(Promise.resolve(resolvedParams)),
  ]);

  const items = initialData?.items ?? [];
  const nextCursor = initialData?.nextCursor ?? null;

  return (
    <div className="mx-auto w-full max-w-7xl px-6 py-10 lg:px-8">
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-2xl font-semibold tracking-tight">Products</h1>
      </div>

      <ProductListClient
        initialItems={items}
        initialCursor={nextCursor}
        categories={categories}
        initialSearchParams={resolvedParams}
      />
    </div>
  );
}
