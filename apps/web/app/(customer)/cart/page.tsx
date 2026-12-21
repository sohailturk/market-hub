'use client';

import * as React from 'react';
import Link from 'next/link';
import { useGuestTokenStore } from '@/stores/guest-token-store';
import { useSession } from '@/lib/query/hooks/use-session';
import { useCart, useRemoveCartItem } from '@/lib/query/hooks/cart';
import { useUiStore } from '@/stores/ui-store';
import { CartDrawer } from '@/components/features/cart/cart-drawer';
import { CartItem } from '@/components/features/cart/cart-item';
import { formatMoney } from '@/lib/format/money';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter } from '@/components/ui/card';

export default function CartPage() {
  const { data: session, isPending: sessionPending } = useSession();
  const isAuthenticated = !!session?.user;
  const { token: guestToken } = useGuestTokenStore();
  const { setCartOpen } = useUiStore();
  const cartReady = !sessionPending && (isAuthenticated || !!guestToken);

  const { data: cart, isPending, isError, refetch } = useCart(
    isAuthenticated ? undefined : guestToken ?? undefined,
    { enabled: cartReady },
  );

  const removeCartItem = useRemoveCartItem(
    isAuthenticated ? undefined : guestToken ?? undefined,
  );

  const items = cart?.items ?? [];
  const subtotal = items.reduce(
    (sum, item) => sum + item.variant.priceMinor * item.quantity,
    0,
  );
  const currency = items[0]?.variant.currency ?? 'PKR';

  const hasUnavailable = items.some(
    (i) => !i.variant.isActive || i.variant.availableQuantity < i.quantity,
  );

  const handleRemove = (variantId: string) => {
    removeCartItem.mutate(variantId);
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-10 lg:px-8">
      <h1 className="text-2xl md:text-3xl font-semibold tracking-tight leading-tight mb-8">
        Your cart
      </h1>

      {isPending ? (
        <div className="space-y-3" aria-busy="true">
          <div className="h-20 animate-pulse rounded-lg bg-muted" />
          <div className="h-20 animate-pulse rounded-lg bg-muted" />
        </div>
      ) : isError ? (
        <div className="text-center py-10">
          <p className="text-sm text-destructive mb-4">Your cart could not be loaded.</p>
          <Button variant="outline" onClick={() => { void refetch(); }}>
            Try again
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="text-center py-10">
          <p className="text-sm text-muted-foreground">
            Your cart is empty.
          </p>
          <Button
            variant="outline"
            onClick={() => {
              setCartOpen(false);
              window.location.href = '/products';
            }}
          >
            Browse products
          </Button>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-4">
            {items.map((item) => (
              <CartItem
                key={item.id}
                item={{
                  id: item.id,
                  variantId: item.variantId,
                  quantity: item.quantity,
                  priceWhenAddedMinor: item.priceWhenAddedMinor,
                  variant: {
                    id: item.variant.id,
                    sku: item.variant.sku,
                    priceMinor: item.variant.priceMinor,
                    compareAtMinor: item.variant.compareAtMinor,
                    currency: item.variant.currency,
                    isActive: item.variant.isActive,
                    productId: item.variant.productId,
                    availableQuantity: item.variant.availableQuantity ?? 0,
                  },
                }}
                guestToken={isAuthenticated ? undefined : guestToken ?? undefined}
                priceChanged={item.variant.priceMinor !== item.priceWhenAddedMinor}
                onRemove={handleRemove}
              />
            ))}
          </div>

          <div className="lg:col-span-1">
            <Card>
              <CardContent>
                <div className="flex justify-between pb-4 border-b border-zinc-200">
                  <span className="text-sm text-muted-foreground">Estimated subtotal</span>
                  <span className="text-sm font-semibold tabular-nums">
                    {formatMoney({ amountMinor: subtotal, currency })}
                  </span>
                </div>
                {hasUnavailable && (
                  <p className="text-xs text-amber-800 bg-amber-50 rounded-lg p-3 mt-4">
                    Some items are no longer available. Please update your
                    cart before checking out.
                  </p>
                )}
              </CardContent>
              <CardFooter>
                <Button
                  variant="default"
                  className="w-full"
                  disabled={hasUnavailable || isPending}
                  onClick={() => {
                    setCartOpen(false);
                    window.location.href = '/checkout';
                  }}
                >
                  {isPending ? 'Updating…' : 'Proceed to checkout'}
                </Button>
              </CardFooter>
            </Card>

            <div className="mt-6 text-center">
              <p className="text-sm text-muted-foreground">
                Or continue shopping
              </p>
              <Link
                href="/products"
                className="mt-2 inline-flex items-center justify-center rounded-lg border border-zinc-200 px-6 py-3 text-sm font-medium hover:bg-zinc-100"
              >
                Browse products
              </Link>
            </div>
          </div>
        </div>
      )}

      <CartDrawer
        open={false}
        onClose={() => setCartOpen(false)}
        guestToken={isAuthenticated ? undefined : guestToken ?? undefined}
        enabled={cartReady}
      />
    </div>
  );
}