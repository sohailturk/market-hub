'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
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
 * One of the customer's orders (M8): status, per-merchant snapshot items,
 * totals, payment summary and delivery address, all from the server
 * record. Another customer's order reads as not found.
 */
export default function OrderDetailPage() {
  const router = useRouter();
  const params = useParams();
  const rawId = params.id;
  const orderId =
    typeof rawId === 'string' ? rawId : Array.isArray(rawId) ? rawId[0] : null;

  const { data, isPending, error, refetch } = useOrder(orderId);
  const order = data?.order;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <Link
        href="/orders"
        className="mb-6 inline-flex items-center gap-1 text-sm font-medium text-primary underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Your orders
      </Link>

      {isPending ? (
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : error || !order ? (
        <Card className="mx-auto max-w-md">
          <CardContent className="space-y-4 py-8 text-center" role="alert">
            <p className="text-sm text-destructive">
              {error ? errorMessage(error) : 'We could not load this order.'}
            </p>
            {error instanceof ApiError && error.requestId && (
              <p className="text-xs text-muted-foreground">
                Request id: {error.requestId}
              </p>
            )}
            <div className="flex justify-center gap-2">
              <Button type="button" variant="outline" onClick={() => refetch()}>
                Try again
              </Button>
              <Button type="button" variant="ghost" onClick={() => router.push('/orders')}>
                Back to orders
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold leading-tight tracking-tight tabular-nums">
              Order {order.orderNumber}
            </h1>
            <Badge
              variant="outline"
              className={`${getStatusStyle(order.status).bg} ${getStatusStyle(order.status).text} ${getStatusStyle(order.status).border}`}
            >
              {getStatusStyle(order.status).label}
            </Badge>
          </div>

          {order.status === 'PENDING_PAYMENT' && (
            <HoldCountdown expiresAt={order.expiresAt} />
          )}

          <OrderDetailView order={order} />
        </div>
      )}
    </div>
  );
}
