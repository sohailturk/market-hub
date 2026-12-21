'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { useUpdateCartItem } from '@/lib/query/hooks/cart';

export interface QuantityStepperProps {
  variantId: string;
  quantity: number;
  available: number;
  guestToken?: string;
  disabled?: boolean;
}

export function QuantityStepper({
  variantId,
  quantity,
  available,
  guestToken,
  disabled: disabledProp,
}: QuantityStepperProps) {
  const updateMutation = useUpdateCartItem(guestToken);
  const isDisabled = disabledProp || updateMutation.isPending;

  const decrement = () => {
    if (quantity > 1 && !isDisabled) {
      updateMutation.mutate({ variantId, quantity: quantity - 1 });
    }
  };

  const increment = () => {
    if (quantity < available && !isDisabled) {
      updateMutation.mutate({ variantId, quantity: quantity + 1 });
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        onClick={decrement}
        disabled={isDisabled || quantity <= 1}
        aria-label="Decrease quantity"
      >
        −
      </Button>
      <span className="w-8 text-sm text-center text-zinc-900 tabular-nums">
        {quantity}
      </span>
      <Button
        variant="outline"
        size="sm"
        onClick={increment}
        disabled={
          isDisabled || quantity >= available || available === 0
        }
        aria-label="Increase quantity"
      >
        +
      </Button>
      {updateMutation.isPending && (
        <span className="text-xs text-muted-foreground">Updating…</span>
      )}
    </div>
  );
}
