'use client';

import * as React from 'react';
import { formatMoney } from '@/lib/format/money';

export interface PriceTagProps {
  price: { amountMinor: number; currency: string };
  compareAt?: { amountMinor: number; currency: string } | null;
  className?: string;
}

export function PriceTag({
  price,
  compareAt,
  className,
}: PriceTagProps) {
  return (
    <span className={className} data-testid="price-tag">
      <span className="font-semibold tabular-nums">
        {formatMoney(price)}
      </span>
      {compareAt && compareAt.amountMinor > price.amountMinor && (
        <span
          className="ml-1.5 text-xs text-muted-foreground line-through tabular-nums"
        >
          {formatMoney(compareAt)}
        </span>
      )}
    </span>
  );
}
