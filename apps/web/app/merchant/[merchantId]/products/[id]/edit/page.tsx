'use client';

import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { apiRequest } from '@/lib/api/client';
import { ProductForm } from '@/components/features/catalog/product-form';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { Skeleton } from '@/components/ui/skeleton';

interface MerchantResponse {
  id: string;
  name: string;
}

interface ProductRecord {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  categoryId: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  merchantId: string;
}

export default function EditProductPage() {
  const router = useRouter();
  const params = useParams();
  const productId = params.id as string;
  const merchantId = params.merchantId as string;
  const [product, setProduct] = useState<ProductRecord | null>(null);
  const [merchant, setMerchant] = useState<MerchantResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const merchants = await apiRequest<{ merchants: MerchantResponse[] }>(
          '/merchants/me',
          { refreshOn401: true },
        );
        const merchant = merchants.merchants.find((m) => m.id === merchantId);
        if (!merchant) {
          router.push('/merchant');
          return;
        }
        if (!cancelled) {
          setMerchant(merchant);
        }
        // The public product detail endpoint only serves ACTIVE products of
        // approved merchants, so merchant-owned DRAFT/ARCHIVED products must
        // be loaded from the member-scoped listing instead.
        const data = await apiRequest<{ items: ProductRecord[] }>(
          `/catalog/products/mine?merchant=${encodeURIComponent(merchantId)}`,
          { refreshOn401: true },
        );
        const found = data.items.find(
          (item) => item.id === productId && item.merchantId === merchantId,
        );
        if (!found) {
          router.push(`/merchant/${merchantId}/products`);
          return;
        }
        if (!cancelled) {
          setProduct(found);
        }
      } catch {
        if (!cancelled) router.push(`/merchant/${merchantId}/products`);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [productId, merchantId, router]);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-2xl px-6 py-10 lg:px-8">
        <Card>
          <CardHeader>
            <Skeleton className="h-6 w-48" />
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!product || !merchant) {
    return (
      <div className="mx-auto w-full max-w-2xl px-6 py-10 lg:px-8">
        <Card>
          <CardContent className="p-8 text-center">
            <p className="text-destructive">Product not found.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-6 py-10 lg:px-8">
      <div className="flex items-center justify-between mb-6">
        <Link href={`/merchant/${merchantId}/products`}>
          <Button variant="outline" size="sm">
            ← Back to products
          </Button>
        </Link>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Edit product</CardTitle>
        </CardHeader>
        <CardContent>
          <ProductForm
            mode="edit"
            productId={productId}
            merchantId={merchantId}
            initialData={{
              title: product.title,
              slug: product.slug,
              description: product.description,
              categoryId: product.categoryId,
              status: product.status,
            }}
            onSuccess={() => {
              router.push(`/merchant/${merchantId}/products`);
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}