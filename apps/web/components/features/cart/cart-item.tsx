'use client';

import * as React from 'react';
import { formatMoney } from '@/lib/format/money';
import { Button } from '@/components/ui/button';
import { QuantityStepper } from '@/components/ui/quantity-stepper';
import { getStatusStyle } from '@/lib/status';
import { Badge } from '@/components/ui/badge';

export interface CartItemProps {
  item: {
    id: string;
    variantId: string;
    quantity: number;
    priceWhenAddedMinor: number;
    variant: {
      id: string;
      sku: string;
      priceMinor: number;
      compareAtMinor: number | null;
      currency: string;
      isActive: boolean;
      productId: string;
      merchantId?: string;
      availableQuantity?: number;
    };
  };
  guestToken?: string;
  priceChanged?: boolean;
  stockLimited?: boolean;
  onRemove?: (variantId: string) => void;
}

export function CartItem({
  item,
  guestToken,
  priceChanged = false,
  stockLimited = false,
  onRemove,
}: CartItemProps) {
  const currentPrice = item.variant.priceMinor;
  const priceChangedNotice =
    priceChanged && currentPrice !== item.priceWhenAddedMinor;

  return (
    <div className="flex flex-col gap-4 pt-4 border-t border-zinc-200">
      <div className="flex items-center gap-4">
        <div className="flex-shrink-0 aspect-square bg-muted rounded-lg overflow-hidden">
          {item.variant.isActive ? (
            <span className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
              Image
            </span>
          ) : (
            <Badge variant="secondary" className="bg-zinc-200 text-zinc-500">
              Inactive
            </Badge>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-zinc-900 truncate">
              SKU: {item.variant.sku}
            </span>
            {!item.variant.isActive && (
              <Badge variant="destructive" className="text-xs">
                Unavailable
              </Badge>
            )}
          </div>
          {priceChangedNotice && (
            <p className="text-xs text-amber-800 bg-amber-50 rounded-lg p-2 mt-2">
              Price changed: {formatMoney({
                amountMinor: currentPrice,
                currency: item.variant.currency,
              })} (was {formatMoney({
                amountMinor: item.priceWhenAddedMinor,
                currency: item.variant.currency,
              })})
            </p>
          )}
          {stockLimited && (
            <p className="text-xs text-amber-800 bg-amber-50 rounded-lg p-2 mt-2">
              Quantity capped at available stock.
            </p>
          )}
        </div>

        <div className="flex flex-col items-end gap-2">
          <div className="text-right">
            <span className="text-sm font-semibold tabular-nums text-zinc-900">
              {formatMoney({
                amountMinor: currentPrice * item.quantity,
                currency: item.variant.currency,
              })}
            </span>
          </div>
          <QuantityStepper
            variantId={item.variantId}
            quantity={item.quantity}
            available={item.variant.availableQuantity ?? 0}
            guestToken={guestToken}
            disabled={!item.variant.isActive}
          />
          <Button
            variant="destructive"
            size="sm"
            onClick={() => onRemove?.(item.variantId)}
          >
            Remove
          </Button>
        </div>
      </div>
    </div>
  );
}
