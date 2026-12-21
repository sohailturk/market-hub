import { notFound } from 'next/navigation';
import { serverApiRequest } from '@/lib/api/server';
import type { ProductDetailResponse } from '@/lib/api/catalog';
import { ProductDetail } from '@/components/features/catalog/product-detail';

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolvedParams = await params;
  let data: ProductDetailResponse;
  try {
    data = await serverApiRequest<ProductDetailResponse>(
      `/catalog/products/${resolvedParams.id}`,
    );
  } catch (err) {
    const e = err as { status?: number } | undefined;
    if (e?.status === 404) {
      notFound();
    }
    throw err;
  }

  if (!data.product) {
    notFound();
  }

  return <ProductDetail product={data.product} />;
}