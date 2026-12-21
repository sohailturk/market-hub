'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { CheckCircle2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { HoldCountdown } from '@/components/features/checkout/hold-countdown';
import { OrderDetailView } from '@/components/features/orders/order-detail-view';
import { useOrder } from '@/lib/query/hooks/checkout';
import { getStatusStyle } from '@/lib/status';
import { ApiError } from '@/lib/api/errors';
import { errorMessage } from '@/lib/api/client';

/**
 * Order confirmation (M7, payment status from M8): shows the placed order
 * from the server — its number, immutable item snapshots, totals, the
 * snapshotted shipping address, the payment summary and, while still
 * unpaid, the live 15-minute hold countdown.
 */
export default function CheckoutSuccessPage() {
  return (
    <React.Suspense
      fallback={
        <Shell>
          <div className="space-y-4" aria-busy="true">
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        </Shell>
      }
    >
      <CheckoutSuccessContent />
    </React.Suspense>
  );
}

function CheckoutSuccessContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const orderId = searchParams.get('orderId');
  const { data, isPending, error, refetch } = useOrder(orderId);
  const order = data?.order;

  if (!orderId) {
    return (
      <Shell>
        <Card>
          <CardContent className="space-y-4 py-8 text-center">
            <p className="text-sm text-muted-foreground">
              No order was specified. If you just placed an order, open it
              from your order history.
            </p>
            <Button onClick={() => router.push('/products')}>
              Continue shopping
            </Button>
          </CardContent>
        </Card>
      </Shell>
    );
  }

  if (isPending) {
    return (
      <Shell>
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      </Shell>
    );
  }

  if (error || !order) {
    const requestId = error instanceof ApiError ? error.requestId : undefined;
    return (
      <Shell>
        <Card>
          <CardContent className="space-y-4 py-8 text-center" role="alert">
            <p className="text-sm text-destructive">
              {error
                ? errorMessage(error)
                : 'We could not load your order.'}
            </p>
            {requestId && (
              <p className="text-xs text-muted-foreground">
                Request id: {requestId}
              </p>
            )}
            <Button type="button" variant="outline" onClick={() => refetch()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      </Shell>
    );
  }

  const statusStyle = getStatusStyle(order.status);
  const paymentStatus = order.payment?.status;
  const paymentNote =
    paymentStatus === 'SUCCEEDED'
      ? 'Payment confirmed — your order is paid.'
      : paymentStatus === 'FAILED'
        ? 'Payment failed. Your reserved items were released — you can place a new order any time.'
        : paymentStatus === 'REFUND_REQUIRED'
          ? 'This payment needs a refund. Our team will follow up — no action is needed from you.'
          : 'Payment is being processed. This page will show your payment status as soon as the provider confirms it.';

  return (
    <Shell>
      <div className="space-y-6">
        <Card>
          <CardContent className="space-y-4 py-6">
            <div className="flex items-center gap-3">
              <CheckCircle2
                className="h-8 w-8 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              <div>
                <h2 className="text-xl font-semibold tracking-tight">
                  Order placed
                </h2>
                <p className="text-sm text-muted-foreground">
                  Order{' '}
                  <span className="font-medium text-foreground tabular-nums">
                    {order.orderNumber}
                  </span>
                </p>
              </div>
              <Badge
                variant="outline"
                className={`ml-auto ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border}`}
              >
                {statusStyle.label}
              </Badge>
            </div>
            {order.status === 'PENDING_PAYMENT' && (
              <HoldCountdown expiresAt={order.expiresAt} />
            )}
            <p className="text-sm text-muted-foreground">{paymentNote}</p>
          </CardContent>
        </Card>

        <OrderDetailView order={order} />
      </div>
    </Shell>
  );
}

function Shell({ children }: React.PropsWithChildren) {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <h1 className="sr-only">Order confirmation</h1>
      {children}
    </div>
  );
}
