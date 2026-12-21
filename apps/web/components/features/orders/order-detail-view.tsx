import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getStatusStyle } from '@/lib/status';
import { formatMoney } from '@/lib/format/money';
import type { CheckoutResponse } from '@markethub/contracts';

export interface OrderDetailViewProps {
  order: CheckoutResponse;
}

/**
 * Presentational order body shared by the checkout confirmation (M7) and
 * the customer order pages (M8): per-merchant snapshot items, totals, the
 * payment summary and the snapshotted delivery address. All values come
 * from the server order record; nothing is recomputed for charging here.
 */
export function OrderDetailView({ order }: OrderDetailViewProps) {
  const paymentStyle = order.payment
    ? getStatusStyle(order.payment.status)
    : null;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        {order.merchantOrders.map((merchantOrder) => (
          <Card key={merchantOrder.id}>
            <CardHeader>
              <CardTitle className="text-base">
                Shop items ({getStatusStyle(merchantOrder.status).label})
                <span className="ml-2 text-sm font-normal text-muted-foreground tabular-nums">
                  {formatMoney({
                    amountMinor: merchantOrder.subtotalMinor,
                    currency: order.currency,
                  })}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-zinc-200">
                {merchantOrder.items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start justify-between gap-3 py-3 text-sm first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{item.productTitle}</p>
                      <p className="text-muted-foreground">
                        {item.sku} · Qty {item.quantity}
                      </p>
                    </div>
                    <span className="font-medium tabular-nums">
                      {formatMoney({
                        amountMinor: item.lineTotalMinor,
                        currency: order.currency,
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Totals</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd className="tabular-nums">
                  {formatMoney({
                    amountMinor: order.subtotalMinor,
                    currency: order.currency,
                  })}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Shipping</dt>
                <dd className="tabular-nums">
                  {formatMoney({
                    amountMinor: order.shippingMinor,
                    currency: order.currency,
                  })}
                </dd>
              </div>
              {order.discountMinor > 0 && (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Discount</dt>
                  <dd className="tabular-nums">
                    −
                    {formatMoney({
                      amountMinor: order.discountMinor,
                      currency: order.currency,
                    })}
                  </dd>
                </div>
              )}
              <div className="flex justify-between border-t border-zinc-200 pt-2 font-semibold">
                <dt>Total</dt>
                <dd className="tabular-nums">
                  {formatMoney({
                    amountMinor: order.totalMinor,
                    currency: order.currency,
                  })}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        {order.payment && paymentStyle && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Payment</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Status</span>
                <Badge
                  variant="outline"
                  className={`${paymentStyle.bg} ${paymentStyle.text} ${paymentStyle.border}`}
                >
                  {paymentStyle.label}
                </Badge>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Amount</span>
                <span className="tabular-nums">
                  {formatMoney({
                    amountMinor: order.payment.amountMinor,
                    currency: order.payment.currency,
                  })}
                </span>
              </div>
              {order.payment.failureCode && (
                <p className="text-xs text-rose-700">
                  Payment did not go through. Please check your payment method and try placing a new order.
                </p>
              )}
              {order.payment.status === 'REFUND_REQUIRED' && (
                <p className="text-xs text-amber-800">
                  This payment needs a refund. Our team will follow up — no
                  action is needed from you.
                </p>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Delivery address</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p className="font-medium">{order.shippingAddress.recipientName}</p>
            <p className="text-muted-foreground">
              {order.shippingAddress.line1}
              {order.shippingAddress.line2
                ? `, ${order.shippingAddress.line2}`
                : ''}
              , {order.shippingAddress.city},{' '}
              {order.shippingAddress.province}{' '}
              {order.shippingAddress.postalCode ?? ''} ·{' '}
              {order.shippingAddress.country}
            </p>
            <p className="mt-1 text-muted-foreground">
              {order.shippingAddress.phone}
            </p>
          </CardContent>
        </Card>

        {(order.payments?.length ?? 0) > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Payment history</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm">
                {(order.payments ?? []).map((p) => (
                  <li key={p.id} className="flex items-center justify-between">
                    <span>{getStatusStyle(p.status).label}</span>
                    <span className="tabular-nums">{formatMoney({ amountMinor: p.amountMinor, currency: p.currency })}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}

        <Link
          href="/products"
          className="inline-flex text-sm font-medium text-primary underline"
        >
          Continue shopping
        </Link>
      </div>
    </div>
  );
}
