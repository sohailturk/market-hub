'use client';

import * as React from 'react';
import { formatMoney } from '@/lib/format/money';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter } from '@/components/ui/card';
import { CartItem } from './cart-item';
import { useCart, useRemoveCartItem } from '@/lib/query/hooks/cart';
import { useUiStore } from '@/stores/ui-store';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';

export interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  guestToken?: string;
  enabled?: boolean;
}

export function CartDrawer({
  open,
  onClose,
  guestToken,
  enabled = true,
}: CartDrawerProps) {
  const router = useRouter();
  const { setCartOpen } = useUiStore();
  const { data: cart, isPending, isError, refetch } = useCart(guestToken, { enabled });
  const removeMutation = useRemoveCartItem(guestToken);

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
    removeMutation.mutate(variantId);
  };

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Shopping cart"
      className="fixed inset-0 z-50 flex items-start justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="absolute inset-0 bg-zinc-900/50 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative w-full max-w-md bg-card border-l border-zinc-200 shadow-xl flex flex-col h-full animate-in slide-in-from-right duration-200">
        <div className="flex items-center justify-between p-6 border-b border-zinc-200">
          <h2 className="text-lg font-semibold tracking-tight">Your cart</h2>
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            className="rounded-full p-1"
            aria-label="Close cart"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {isPending && (
            <div className="space-y-3" aria-busy="true">
              <div className="h-20 animate-pulse rounded-lg bg-muted" />
              <div className="h-20 animate-pulse rounded-lg bg-muted" />
            </div>
          )}

          {isError && !isPending && (
            <div className="text-center py-10">
              <p className="text-sm text-destructive mb-4">Your cart could not be loaded.</p>
              <Button variant="outline" onClick={() => { void refetch(); }}>
                Try again
              </Button>
            </div>
          )}

          {!isPending && !isError && items.length === 0 ? (
            <div className="text-center py-10">
              <p className="text-sm text-muted-foreground">
                Your cart is empty.
              </p>
              <Button
                variant="outline"
                onClick={() => {
                  onClose();
                  setCartOpen(false);
                  router.push('/products');
                }}
              >
                Browse products
              </Button>
            </div>
          ) : (
            <>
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
                      availableQuantity: item.variant.availableQuantity,
                    },
                  }}
                  guestToken={guestToken}
                  priceChanged={item.variant.priceMinor !== item.priceWhenAddedMinor}
                  onRemove={handleRemove}
                />
              ))}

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
                      onClose();
                      setCartOpen(false);
                      router.push('/checkout');
                    }}
                  >
                    {isPending ? 'Updating…' : 'Proceed to checkout'}
                  </Button>
                </CardFooter>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
