'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useSession } from '@/lib/query/hooks/use-session';
import { getStatusStyle } from '@/lib/status';
import { formatMoney } from '@/lib/format/money';
import { formatDate } from '@/lib/format/date';
import { ApiError } from '@/lib/api/errors';
import { errorMessage } from '@/lib/api/client';
import { checkoutApi } from '@/lib/api/checkout';

/** The signed-in customer's order history (M8 order history). */
export default function OrdersPage() {
  const router = useRouter();
  const { data: session, isPending: sessionPending } = useSession();
  const signedIn = !!session?.user;

  const ordersQuery = useInfiniteQuery({
    queryKey: ['orders', 'infinite'],
    queryFn: async ({ pageParam }) => {
      return checkoutApi.listOrders(pageParam as string | undefined);
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: signedIn && !sessionPending,
    staleTime: 30 * 1000,
    retry: 1,
  });

  const { data, isPending, isError, error, fetchNextPage, hasNextPage, isFetchingNextPage } = ordersQuery;

  // Flatten all pages into a single array
  const orders = data?.pages.flatMap((page) => page.items) ?? [];

  const loading = sessionPending || (isPending && orders.length === 0);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <h1 className="mb-8 text-2xl font-semibold leading-tight tracking-tight md:text-3xl">
        Your orders
      </h1>

      {loading ? (
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : !signedIn ? (
        <Card className="mx-auto max-w-md">
          <CardHeader>
            <CardTitle>Sign in to see your orders</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Your orders are tied to your account. Sign in to view them.
            </p>
            <Button
              className="w-full"
              onClick={() => router.push('/login?next=%2Forders')}
            >
              Sign in
            </Button>
          </CardContent>
        </Card>
      ) : isError ? (
        <Card className="mx-auto max-w-md">
          <CardContent className="space-y-4 py-8 text-center" role="alert">
            <p className="text-sm text-destructive">{errorMessage(error)}</p>
            {error instanceof ApiError && error.requestId && (
              <p className="text-xs text-muted-foreground">
                Request id: {error.requestId}
              </p>
            )}
            <Button type="button" variant="outline" onClick={() => ordersQuery.refetch()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : orders.length === 0 ? (
        <Card className="mx-auto max-w-md">
          <CardHeader>
            <CardTitle>No orders yet</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              When you place an order it will show up here.
            </p>
            <Button className="w-full" onClick={() => router.push('/products')}>
              Browse products
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <ul className="space-y-4">
            {orders.map((order) => {
              const style = getStatusStyle(order.status);
              return (
                <li key={order.id}>
                  <Link
                    href={`/orders/${order.id}`}
                    className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    aria-label={`View order ${order.orderNumber}`}
                  >
                    <Card className="transition-shadow hover:shadow-sm">
                      <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
                        <div className="min-w-0">
                          <p className="font-semibold tabular-nums">
                            {order.orderNumber}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {formatDate(order.placedAt)}
                          </p>
                        </div>
                        <Badge
                          variant="outline"
                          className={`${style.bg} ${style.text} ${style.border}`}
                        >
                          {style.label}
                        </Badge>
                        <span className="ml-auto font-semibold tabular-nums">
                          {formatMoney({
                            amountMinor: order.totalMinor,
                            currency: order.currency,
                          })}
                        </span>
                      </CardContent>
                    </Card>
                  </Link>
                </li>
              );
            })}
          </ul>
          {hasNextPage && (
            <div className="mt-6 flex justify-center">
              <Button
                type="button"
                variant="outline"
                onClick={() => fetchNextPage()}
                disabled={isFetchingNextPage}
              >
                {isFetchingNextPage ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}