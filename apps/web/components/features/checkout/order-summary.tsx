import { formatMoney } from '@/lib/format/money';
import type { CartItemWithVariant } from '@/lib/api/cart';

export interface OrderSummaryProps {
  items: CartItemWithVariant[];
}

/**
 * Checkout order summary. Amounts are display-only: the server recomputes
 * every total authoritatively at checkout, so a price changed since the
 * item was added is flagged instead of silently charged.
 */
export function OrderSummary({ items }: OrderSummaryProps) {
  const currency = items[0]?.variant.currency ?? 'PKR';
  const subtotal = items.reduce(
    (sum, item) => sum + item.variant.priceMinor * item.quantity,
    0,
  );

  return (
    <div className="space-y-4">
      <ul className="space-y-3">
        {items.map((item) => {
          const priceChanged =
            item.priceWhenAddedMinor !== item.variant.priceMinor;
          return (
            <li key={item.id} className="text-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium" title={item.variant.sku}>
                    {item.variant.sku}
                  </p>
                  <p className="text-muted-foreground tabular-nums">
                    Qty {item.quantity}
                  </p>
                </div>
                <span className="font-medium tabular-nums">
                  {formatMoney({
                    amountMinor: item.variant.priceMinor * item.quantity,
                    currency: item.variant.currency,
                  })}
                </span>
              </div>
              {priceChanged && (
                <p className="mt-1 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800">
                  Price changed from{' '}
                  {formatMoney({
                    amountMinor: item.priceWhenAddedMinor,
                    currency: item.variant.currency,
                  })}{' '}
                  to{' '}
                  {formatMoney({
                    amountMinor: item.variant.priceMinor,
                    currency: item.variant.currency,
                  })}
                  . You will be charged the current price.
                </p>
              )}
            </li>
          );
        })}
      </ul>

      <dl className="space-y-2 border-t border-zinc-200 pt-4 text-sm">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Estimated subtotal</dt>
          <dd className="tabular-nums">
            {formatMoney({ amountMinor: subtotal, currency })}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Shipping</dt>
          <dd className="tabular-nums">
            {formatMoney({ amountMinor: 0, currency })}
          </dd>
        </div>
        <div className="flex justify-between border-t border-zinc-200 pt-2 text-base font-semibold">
          <dt>Estimated total</dt>
          <dd className="tabular-nums">
            {formatMoney({ amountMinor: subtotal, currency })}
          </dd>
        </div>
      </dl>
    </div>
  );
}
