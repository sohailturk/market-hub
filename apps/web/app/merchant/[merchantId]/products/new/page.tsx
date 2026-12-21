'use client';

import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { apiRequest } from '@/lib/api/client';
import { ProductForm } from '@/components/features/catalog/product-form';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

interface MerchantResponse {
  id: string;
  name: string;
}

export default function NewProductPage() {
  const router = useRouter();
  const params = useParams();
  const merchantId = params.merchantId as string;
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
      } catch {
        if (!cancelled) router.push('/merchant');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [merchantId, router]);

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

  if (!merchant) {
    return (
      <div className="mx-auto w-full max-w-2xl px-6 py-10 lg:px-8">
        <Card>
          <CardContent className="p-8 text-center">
            <p className="text-destructive">Merchant not found.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-6 py-10 lg:px-8">
      <Card>
        <CardHeader>
          <CardTitle>Add a product for {merchant.name}</CardTitle>
        </CardHeader>
        <CardContent>
          <ProductForm
            mode="create"
            merchantId={merchantId}
            onSuccess={() => {
              router.push(`/merchant/${merchantId}/products`);
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}