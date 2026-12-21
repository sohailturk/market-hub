'use client';

import Link from 'next/link';
import * as React from 'react';
import { useGuestTokenStore } from '@/stores/guest-token-store';
import { useSession } from '@/lib/query/hooks/use-session';
import { PriceTag } from '@/components/ui/price-tag';
import { getStatusStyle } from '@/lib/status';
import { Badge } from '@/components/ui/badge';
import { formatMoney } from '@/lib/format/money';
import { AddToCartButton } from '@/components/features/cart/add-to-cart-button';
import type { ProductDetailResponse } from '@/lib/api/catalog';
import { apiRequest } from '@/lib/api/client';
import { useQuery } from '@tanstack/react-query';

export interface ProductDetailProps {
  product: ProductDetailResponse['product'];
}

export function ProductDetail({ product }: ProductDetailProps) {
  // Render the server-provided product directly (no redundant refetch, #79).
  const prod = product;
  const [selectedVariantId, setSelectedVariantId] = React.useState<string>(
    prod.variants[0]?.id ?? '',
  );
  const selectedVariant =
    prod.variants.find((v) => v.id === selectedVariantId) ?? prod.variants[0];
  const firstVariant = selectedVariant;
  const style = getStatusStyle(prod.status);

  const [quantity, setQuantity] = React.useState(1);
  const { token: guestToken } = useGuestTokenStore();
  const { data: session } = useSession();

  // Reset quantity when variant changes to avoid exceeding the new variant's stock.
  React.useEffect(() => {
    setQuantity(1);
  }, [selectedVariantId]);

  // Public detail is only served for ACTIVE products of APPROVED merchants
  // (API-enforced); availability is authoritative from the server at add time.
  const merchantApproved = (prod as { merchant?: { status?: string } | null }).merchant?.status === 'APPROVED';
  const available = firstVariant?.availableQuantity ?? (firstVariant?.isActive ? 0 : 0);

  const styleProps = {
    bg: style.bg,
    text: style.text,
    border: style.border,
  };

  // Fetch file URLs for product images
  const imageFileIds = prod.images?.map((img) => img.fileId) ?? [];
  const { data: fileUrls } = useQuery({
    queryKey: ['fileUrls', imageFileIds],
    queryFn: async () => {
      if (imageFileIds.length === 0) return {};
      const urls: Record<string, string> = {};
      // Fetch URLs sequentially to avoid overwhelming the API
      for (const fileId of imageFileIds) {
        try {
          const res = await apiRequest<{ url: string }>(`/files/${fileId}/url`, {
            refreshOn401: true,
          });
          urls[fileId] = res.url;
        } catch {
          urls[fileId] = '';
        }
      }
      return urls;
    },
    enabled: imageFileIds.length > 0,
    staleTime: 5 * 60 * 1000,
  });

  const getImageUrl = (fileId: string) => fileUrls?.[fileId] ?? '';


  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-10 lg:px-8">
      <nav className="text-xs text-muted-foreground mb-6">
        <ol className="flex flex-wrap gap-1 text-zinc-500">
          <li>
            <Link href="/" className="hover:text-zinc-700">Home</Link>
          </li>
          <li><span aria-hidden="true">/</span></li>
          <li>{prod.title}</li>
        </ol>
      </nav>

      <div className="grid gap-8 lg:grid-cols-2">
        {/* Gallery / image area */}
        <div className="space-y-4">
          <div className="aspect-square bg-muted rounded-xl border overflow-hidden relative">
            {prod.images?.[0] ? (
              <img
                src={getImageUrl(prod.images[0].fileId) || '/placeholder.png'}
                alt={prod.images[0].altText ?? 'Product image'}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">
                No image
              </div>
            )}
          </div>
          {(prod.images?.slice(1) ?? []).map((image) => (
            <div
              key={image.id}
              className="aspect-[4/5] bg-muted rounded-lg border overflow-hidden"
            >
              <img
                src={getImageUrl(image.fileId) || '/placeholder.png'}
                alt={image.altText ?? 'Product image'}
                className="w-full h-full object-cover"
              />
            </div>
          ))}
        </div>

        {/* Buy box */}
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl md:text-3xl font-semibold tracking-tight leading-tight">
              {prod.title}
            </h1>
            <Badge
              variant="secondary"
              className={`${styleProps.bg} ${styleProps.text} border ${styleProps.border}`}
            >
              {prod.status === 'ACTIVE' ? 'Available' : 'Unavailable'}
            </Badge>
            {(prod as { merchant?: { name?: string } | null }).merchant?.name && (
              <span className="ml-2 text-sm text-muted-foreground">
                Sold by {(prod as { merchant?: { name?: string } }).merchant?.name}
              </span>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-lg text-muted-foreground">Price</p>
            {firstVariant ? (
              <div className="flex items-baseline gap-2">
                <PriceTag
                  price={{
                    amountMinor: firstVariant.priceMinor,
                    currency: firstVariant.currency,
                  }}
                />
                {firstVariant.compareAtMinor &&
                  firstVariant.compareAtMinor > firstVariant.priceMinor && (
                  <PriceTag
                    price={{
                      amountMinor: firstVariant.compareAtMinor,
                      currency: firstVariant.currency,
                    }}
                    className="text-xs"
                  />
                )}
              </div>
            ) : (
              <p className="text-muted-foreground">No variants</p>
            )}
          </div>

          {firstVariant && firstVariant.isActive && prod.status === 'ACTIVE' ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <p className="text-lg text-muted-foreground">Quantity</p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    disabled={quantity <= 1}
                    className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50 disabled:pointer-events-none"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    value={quantity}
                    min="1"
                    max={available}
                    onChange={(e) => {
                      const v = parseInt(e.target.value, 10);
                      setQuantity(Number.isNaN(v) || v < 1 ? 1 : Math.min(v, available));
                    }}
                    className="w-12 rounded-lg border border-zinc-200 bg-white px-2 py-2 text-sm font-medium text-zinc-900 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  />
                  <button
                    onClick={() => setQuantity((q) => Math.min(q + 1, available))}
                    disabled={quantity >= available || available === 0}
                    className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50 disabled:pointer-events-none"
                  >
                    +
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {available > 0 ? `${available} in stock` : 'Out of stock'}
                </p>
              </div>

              <AddToCartButton
                variantId={firstVariant.id}
                available={available}
                isActive={firstVariant.isActive}
                merchantApproved={merchantApproved}
                productActive={prod.status === 'ACTIVE'}
                quantity={quantity}
                guestToken={session?.user ? undefined : guestToken ?? undefined}
                isAuthenticated={!!session?.user}
                className="w-full lg:w-auto"
              />
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              This item is not available for purchase.
            </p>
          )}
        </div>
      </div>

      {prod.variants.length > 1 && (
        <section className="mt-12">
          <h2 className="text-lg font-semibold tracking-tight mb-4">Variants</h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {prod.variants.map((variant) => (
              <button
                key={variant.id}
                type="button"
                onClick={() => setSelectedVariantId(variant.id)}
                aria-pressed={variant.id === selectedVariantId}
                className={
                  variant.id === selectedVariantId
                    ? 'rounded-lg border-2 border-primary p-3 text-sm text-left'
                    : 'rounded-lg border p-3 text-sm text-left'
                }
              >
                <div className="font-medium tabular-nums">
                  {variant.sku}
                </div>
                <PriceTag
                  price={{
                    amountMinor: variant.priceMinor,
                    currency: variant.currency,
                  }}
                  className="mt-1 block"
                />
                {!variant.isActive && (
                  <p className="mt-1 text-xs text-muted-foreground">Inactive</p>
                )}
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="mt-12">
        <h2 className="text-lg font-semibold tracking-tight mb-4">Details</h2>
        <p className="text-muted-foreground">
          {prod.description ?? 'No description available.'}
        </p>
      </section>
    </div>
  );
}