'use client';

import * as React from 'react';
import { useCart, useAddToCart } from '@/lib/query/hooks/cart';
import { useUiStore } from '@/stores/ui-store';
import { Button } from '@/components/ui/button';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface AddToCartButtonProps {
  variantId: string;
  available: number;
  isActive: boolean;
  merchantApproved: boolean;
  productActive: boolean;
  quantity?: number;
  className?: string;
  guestToken?: string;
  isAuthenticated?: boolean;
}

export function AddToCartButton({
  variantId,
  available,
  isActive,
  merchantApproved,
  productActive,
  quantity = 1,
  className,
  guestToken,
  isAuthenticated = false,
}: AddToCartButtonProps) {
  const { setCartOpen } = useUiStore();
  const effectiveGuestToken = isAuthenticated ? undefined : guestToken;
  const addMutation = useAddToCart(effectiveGuestToken);
  // A guest must have the server-issued token before mutating the cart;
  // otherwise /cart/items rejects the request with 403.
  const guestTokenReady = isAuthenticated || !!effectiveGuestToken;
  const { data: cart } = useCart(effectiveGuestToken, { enabled: guestTokenReady });

  const canAdd =
    guestTokenReady &&
    isActive &&
    merchantApproved &&
    productActive &&
    available > 0 &&
    !addMutation.isPending;

  const alreadyAdded = cart?.items.some((i) => i.variantId === variantId);
  const [showAdded, setShowAdded] = React.useState(false);

  React.useEffect(() => {
    if (!addMutation.isSuccess) return;
    setShowAdded(true);
    const timer = setTimeout(() => setShowAdded(false), 1500);
    return () => clearTimeout(timer);
  }, [addMutation.isSuccess]);

  const isAdded = showAdded; // transient thanks state only; already-in-cart stays addable
  void alreadyAdded;

  const handleAdd = () => {
    if (!canAdd) return;
    addMutation.mutate({ variantId, quantity });
  };

  const isDisabled = !canAdd || addMutation.isPending;

  if (isAdded) {
    return (
      <Button
        variant="default"
        size="sm"
        onClick={() => setCartOpen(true)}
        disabled={isDisabled}
        className={cn('w-full', className)}
      >
        <Check className="mr-2 h-4 w-4" />
        Added
      </Button>
    );
  }

  return (
    <Button
      variant="default"
      size="sm"
      onClick={handleAdd}
      disabled={isDisabled}
      className={cn('w-full', className)}
    >
      {addMutation.isPending ? (
        <>
          <svg
            className="mr-2 h-4 w-4 animate-spin"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
          >
            <circle
              className="text-primary"
              cx="12"
              cy="12"
              r="1"
              stroke="currentColor"
              strokeWidth="4"
            />
          </svg>
          Adding…
        </>
      ) : (
        `Add to cart`
      )}
    </Button>
  );
}
